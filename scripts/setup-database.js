import pkg from "pg";
import dotenv from "dotenv";

// Load environment variables
dotenv.config();

const { Pool } = pkg;

// Initialize PostgreSQL connection pool
const pool = new Pool({
  user: process.env.DB_USERNAME || "postgres",
  host: process.env.DB_HOST || "localhost",
  database: process.env.DB_NAME || "ragdb",
  password: process.env.DB_PASSWORD,
  port: parseInt(process.env.DB_PORT) || 5432,
  ssl: process.env.DB_HOST && process.env.DB_HOST.includes('rds.amazonaws.com') ? {
    rejectUnauthorized: false
  } : false,
});

async function setupDatabase() {
  try {
    console.log("🔧 Setting up RAG Voice database...");
    
    // Enable pgvector extension
    console.log("📦 Enabling pgvector extension...");
    await pool.query("CREATE EXTENSION IF NOT EXISTS vector;");
    console.log("✅ pgvector extension enabled");

    // Create documents table
    console.log("📋 Creating documents table...");
    await pool.query(`
      CREATE TABLE IF NOT EXISTS documents (
        id SERIAL PRIMARY KEY,
        content TEXT NOT NULL,
        embedding vector(1536), -- 1536 dimensions for text-embedding-3-small
        filename VARCHAR(255),
        language VARCHAR(10) DEFAULT 'en', -- Language detection (ar/en)
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
    
    // Add language column if it doesn't exist (for existing tables)
    console.log("🔄 Adding language column if missing...");
    await pool.query(`
      ALTER TABLE documents 
      ADD COLUMN IF NOT EXISTS language VARCHAR(10) DEFAULT 'en';
    `);
    console.log("✅ Documents table created");

    // Create index for vector similarity search
    console.log("🔍 Creating vector similarity index...");
    await pool.query(`
      CREATE INDEX IF NOT EXISTS documents_embedding_idx 
      ON documents USING ivfflat (embedding vector_cosine_ops) 
      WITH (lists = 100);
    `);
    console.log("✅ Vector similarity index created");

    // Create updated_at trigger
    console.log("⏰ Creating updated_at trigger...");
    await pool.query(`
      CREATE OR REPLACE FUNCTION update_updated_at_column()
      RETURNS TRIGGER AS $$
      BEGIN
        NEW.updated_at = CURRENT_TIMESTAMP;
        RETURN NEW;
      END;
      $$ language 'plpgsql';
    `);

    await pool.query(`
      DROP TRIGGER IF EXISTS update_documents_updated_at ON documents;
      CREATE TRIGGER update_documents_updated_at
        BEFORE UPDATE ON documents
        FOR EACH ROW
        EXECUTE FUNCTION update_updated_at_column();
    `);
    console.log("✅ Updated_at trigger created");

    // Check if table exists and show stats
    const result = await pool.query(`
      SELECT 
        COUNT(*) as total_documents,
        MAX(created_at) as latest_document
      FROM documents;
    `);
    
    console.log("📊 Database Statistics:");
    console.log(`   Total documents: ${result.rows[0].total_documents}`);
    console.log(`   Latest document: ${result.rows[0].latest_document || 'None'}`);

    console.log("🎉 Database setup completed successfully!");
    
  } catch (error) {
    console.error("❌ Database setup failed:", error);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

// Run setup
setupDatabase();
