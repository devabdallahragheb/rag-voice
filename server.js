import express from "express";
import multer from "multer";
import { readFileSync, unlinkSync } from "fs";
import { ensureDirSync } from "fs-extra";
import pkg from "pg";
import OpenAI from "openai";
import cors from "cors";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";

// Load environment variables
dotenv.config();

const { Pool } = pkg;
const app = express();
const port = process.env.PORT || 3000;

// Get current directory for ES modules
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Ensure uploads directory exists
const uploadsDir = process.env.UPLOAD_DIR || "uploads";
ensureDirSync(uploadsDir);

// Configure multer for file uploads
const upload = multer({
  dest: uploadsDir,
  limits: {
    fileSize: parseInt(process.env.MAX_FILE_SIZE) || 10 * 1024 * 1024, // 10MB default
  },
  fileFilter: (req, file, cb) => {
    // Accept audio files - be more permissive with MIME types
    const allowedMimes = [
      'audio/mpeg',
      'audio/wav',
      'audio/mp3',
      'audio/mp4',
      'audio/m4a',
      'audio/x-m4a',  // Added x-m4a variant
      'audio/webm',
      'audio/ogg',
      'audio/aac',
      'audio/flac',
      'audio/x-wav',
      'audio/wave'
    ];
    
    // Also check file extension as fallback
    const allowedExtensions = ['.mp3', '.wav', '.m4a', '.mp4', '.webm', '.ogg', '.aac', '.flac'];
    const fileExtension = file.originalname.toLowerCase().substring(file.originalname.lastIndexOf('.'));
    
    if (allowedMimes.includes(file.mimetype) || allowedExtensions.includes(fileExtension)) {
      cb(null, true);
    } else {
      console.log(`❌ Rejected file: ${file.originalname}, MIME: ${file.mimetype}`);
      cb(new Error(`Unsupported file type: ${file.mimetype}. Please upload audio files only.`), false);
    }
  }
});

// Initialize OpenAI
const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

// Initialize PostgreSQL connection pool
const pool = new Pool({
  user: process.env.DB_USERNAME || "postgres",
  host: process.env.DB_HOST || "localhost",
  database: process.env.DB_NAME || "ragdb",
  password: process.env.DB_PASSWORD,
  port: parseInt(process.env.DB_PORT) || 5432,
  ssl: process.env.DB_HOST.includes('rds.amazonaws.com') ? {
    rejectUnauthorized: false
  } : false,
});

// Test database connection
pool.on('connect', () => {
  console.log('✅ Connected to PostgreSQL database');
});

pool.on('error', (err) => {
  console.error('❌ PostgreSQL connection error:', err);
});

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({ 
    status: 'healthy', 
    timestamp: new Date().toISOString(),
    version: '1.0.0'
  });
});

// --- Upload and Process Audio ---
app.post("/upload-audio", upload.single("file"), async (req, res) => {
  let filePath = null;
  
  try {
    if (!req.file) {
      return res.status(400).json({ error: "No audio file provided" });
    }

    filePath = req.file.path;
    console.log(`📁 Processing audio file: ${req.file.originalname}`);

    // 1. Transcribe audio -> text using Whisper
    console.log("🎤 Transcribing audio with Whisper...");
    const audioFile = readFileSync(filePath);
    
    const transcript = await openai.audio.transcriptions.create({
      model: "whisper-1",
      file: new File([audioFile], req.file.originalname, { 
        type: req.file.mimetype 
      }),
      // Remove language parameter to enable auto-detection of Arabic and English
    });

    const text = transcript.text;
    console.log(`📝 Transcription: ${text.substring(0, 100)}...`);

    // 2. Create embeddings
    console.log("🔢 Creating embeddings...");
    const embeddingResponse = await openai.embeddings.create({
      model: "text-embedding-3-small",
      input: text,
    });

    const embedding = embeddingResponse.data[0].embedding;
    console.log(`✨ Generated embedding with ${embedding.length} dimensions`);

    // 3. Detect language (simple heuristic)
    const isArabic = /[\u0600-\u06FF]/.test(text);
    const detectedLanguage = isArabic ? 'ar' : 'en';
    console.log(`🌐 Detected language: ${detectedLanguage}`);

    // 4. Store in PostgreSQL with pgvector
    console.log("💾 Storing in database...");
    const result = await pool.query(
      `INSERT INTO documents (content, embedding, filename, language, created_at) 
       VALUES ($1, $2, $3, $4, NOW()) 
       RETURNING id, created_at`,
      [text, JSON.stringify(embedding), req.file.originalname, detectedLanguage]
    );

    const documentId = result.rows[0].id;
    const createdAt = result.rows[0].created_at;

    console.log(`✅ Document stored with ID: ${documentId}`);

    res.json({
      success: true,
      documentId,
      transcript: text,
      filename: req.file.originalname,
      createdAt,
      message: "Audio processed and stored successfully"
    });

  } catch (err) {
    console.error("❌ Error processing audio:", err);
    
    let errorMessage = "Processing failed";
    if (err.message.includes("API key")) {
      errorMessage = "OpenAI API key is invalid or missing";
    } else if (err.message.includes("audio")) {
      errorMessage = "Audio transcription failed";
    } else if (err.message.includes("embedding")) {
      errorMessage = "Embedding generation failed";
    } else if (err.code) {
      errorMessage = `Database error: ${err.message}`;
    }

    res.status(500).json({ 
      error: errorMessage,
      details: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  } finally {
    // Clean up uploaded file
    if (filePath) {
      try {
        unlinkSync(filePath);
        console.log("🗑️ Cleaned up temporary file");
      } catch (cleanupErr) {
        console.warn("⚠️ Failed to cleanup temporary file:", cleanupErr.message);
      }
    }
  }
});

// --- Query with Similarity Search ---
app.post("/query", async (req, res) => {
  try {
    const { query, limit = 5 } = req.body;

    if (!query || typeof query !== 'string') {
      return res.status(400).json({ error: "Query text is required" });
    }

    console.log(`🔍 Processing query: "${query}"`);

    // 1. Embed the query
    console.log("🔢 Creating query embedding...");
    const qEmbeddingRes = await openai.embeddings.create({
      model: "text-embedding-3-small",
      input: query,
    });
    const qEmbed = qEmbeddingRes.data[0].embedding;

    // 2. Search in PostgreSQL using cosine distance
    console.log("🔎 Searching for similar documents...");
    const result = await pool.query(
      `SELECT 
        id,
        content,
        filename,
        language,
        created_at,
        (embedding::vector <=> $1::vector) AS distance
       FROM documents 
       ORDER BY distance 
       LIMIT $2`,
      [JSON.stringify(qEmbed), Math.min(parseInt(limit), 20)] // Cap at 20 results
    );

    const matches = result.rows.map(row => ({
      id: row.id,
      content: row.content,
      filename: row.filename,
      language: row.language,
      createdAt: row.created_at,
      similarity: 1 - row.distance, // Convert distance to similarity score
      relevanceScore: Math.max(0, (1 - row.distance) * 100).toFixed(2)
    }));

    console.log(`📊 Found ${matches.length} similar documents`);

    res.json({
      success: true,
      query,
      matches,
      totalResults: matches.length,
      searchTime: new Date().toISOString()
    });

  } catch (err) {
    console.error("❌ Error processing query:", err);
    
    let errorMessage = "Query failed";
    if (err.message.includes("API key")) {
      errorMessage = "OpenAI API key is invalid or missing";
    } else if (err.message.includes("embedding")) {
      errorMessage = "Query embedding generation failed";
    } else if (err.code) {
      errorMessage = `Database error: ${err.message}`;
    }

    res.status(500).json({ 
      error: errorMessage,
      details: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
});

// --- Get All Documents ---
app.get("/documents", async (req, res) => {
  try {
    const { limit = 10, offset = 0 } = req.query;
    
    const result = await pool.query(
      `SELECT id, content, filename, language, created_at 
       FROM documents 
       ORDER BY created_at DESC 
       LIMIT $1 OFFSET $2`,
      [Math.min(parseInt(limit), 50), parseInt(offset)]
    );

    const countResult = await pool.query('SELECT COUNT(*) FROM documents');
    const totalCount = parseInt(countResult.rows[0].count);

    res.json({
      success: true,
      documents: result.rows,
      pagination: {
        total: totalCount,
        limit: parseInt(limit),
        offset: parseInt(offset),
        hasMore: (parseInt(offset) + parseInt(limit)) < totalCount
      }
    });

  } catch (err) {
    console.error("❌ Error fetching documents:", err);
    res.status(500).json({ 
      error: "Failed to fetch documents",
      details: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
});

// --- Delete Document ---
app.delete("/documents/:id", async (req, res) => {
  try {
    const { id } = req.params;
    
    const result = await pool.query(
      'DELETE FROM documents WHERE id = $1 RETURNING filename',
      [parseInt(id)]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Document not found" });
    }

    res.json({
      success: true,
      message: `Document ${result.rows[0].filename} deleted successfully`
    });

  } catch (err) {
    console.error("❌ Error deleting document:", err);
    res.status(500).json({ 
      error: "Failed to delete document",
      details: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
});

// Error handling middleware
app.use((error, req, res, next) => {
  if (error instanceof multer.MulterError) {
    if (error.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'File too large. Maximum size is 10MB.' });
    }
    if (error.code === 'LIMIT_UNEXPECTED_FILE') {
      return res.status(400).json({ error: 'Unexpected file field' });
    }
    return res.status(400).json({ error: `Upload error: ${error.message}` });
  }
  
  // Handle file filter errors
  if (error.message && error.message.includes('Unsupported file type')) {
    return res.status(400).json({ error: error.message });
  }
  
  console.error('Unhandled error:', error);
  res.status(500).json({ 
    error: 'Internal server error',
    details: process.env.NODE_ENV === 'development' ? error.message : undefined
  });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: 'Endpoint not found' });
});

// Graceful shutdown
process.on('SIGINT', async () => {
  console.log('\n🛑 Shutting down gracefully...');
  await pool.end();
  process.exit(0);
});

// Start server
app.listen(port, () => {
  console.log(`🚀 RAG Voice Server running on http://localhost:${port}`);
  console.log(`📚 API Endpoints:`);
  console.log(`   POST /upload-audio - Upload and process audio files`);
  console.log(`   POST /query - Search similar documents`);
  console.log(`   GET /documents - List all documents`);
  console.log(`   DELETE /documents/:id - Delete a document`);
  console.log(`   GET /health - Health check`);
});
