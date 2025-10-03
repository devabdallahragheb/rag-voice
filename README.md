# 🎤 RAG Voice Application

A powerful voice-enabled RAG (Retrieval-Augmented Generation) application that transcribes audio files, creates embeddings, and enables semantic search through your voice recordings.

## 🚀 Features

- **🎵 Audio Processing**: Upload audio files (MP3, WAV, M4A, WebM, OGG)
- **🤖 AI Transcription**: Uses OpenAI Whisper for accurate speech-to-text
- **🔢 Vector Embeddings**: Creates semantic embeddings using OpenAI's text-embedding-3-small (cheapest option)
- **🔍 Semantic Search**: Find relevant content using vector similarity search
- **💾 PostgreSQL Storage**: Stores transcripts and embeddings in PostgreSQL with pgvector
- **🌐 Modern Web UI**: Beautiful, responsive interface for easy interaction
- **☁️ AWS RDS Ready**: Configured for AWS RDS PostgreSQL

## 🛠️ Tech Stack

- **Backend**: Node.js + Express.js
- **AI Services**: OpenAI Whisper + Embeddings API
- **Database**: PostgreSQL + pgvector extension
- **Frontend**: Vanilla HTML/CSS/JavaScript
- **File Upload**: Multer middleware

## 📋 Prerequisites

- Node.js 18+ installed
- PostgreSQL with pgvector extension
- OpenAI API key
- AWS RDS PostgreSQL instance (configured)

## ⚡ Quick Start

### 1. Clone and Install

```bash
git clone https://github.com/devabdallahragheb/rag-voice.git
cd rag-voice
npm install
```

### 2. Environment Setup

Copy the `.env.example` to `.env` (already configured with your credentials):

```bash
cp .env.example .env
```

The `.env` file is already configured with:
- ✅ OpenAI API Key
- ✅ AWS RDS PostgreSQL connection
- ✅ Server configuration

### 3. Database Setup

Run the database setup script to create tables and indexes:

```bash
npm run setup-db
```

This will:
- Enable pgvector extension
- Create documents table with vector column
- Create vector similarity index
- Set up triggers for timestamps

### 4. Start the Server

```bash
# Development mode with auto-reload
npm run dev

# Production mode
npm start
```

Server will start on `http://localhost:3000`

## 📡 API Endpoints

### Upload Audio
```bash
POST /upload-audio
Content-Type: multipart/form-data

# Example with curl
curl -X POST -F "file=@sample.mp3" http://localhost:3000/upload-audio
```

### Search Documents
```bash
POST /query
Content-Type: application/json

{
  "query": "Tell me about the topic",
  "limit": 5
}

# Example with curl
curl -X POST -H "Content-Type: application/json" \
  -d '{"query":"Tell me about the topic"}' \
  http://localhost:3000/query
```

### List Documents
```bash
GET /documents?limit=10&offset=0
```

### Delete Document
```bash
DELETE /documents/:id
```

### Health Check
```bash
GET /health
```

## 💰 Cost Optimization

This application uses the **cheapest OpenAI models**:

- **Whisper-1**: $0.006 per minute of audio
- **text-embedding-3-small**: $0.00002 per 1K tokens
- **Vector Storage**: 1536 dimensions (optimal for cost/performance)

## 🎯 Usage Workflow

1. **📤 Upload Audio**: Drop audio files via web interface or API
2. **🎤 Transcription**: Whisper converts speech to text
3. **🔢 Embedding**: Text is converted to 1536-dimensional vectors
4. **💾 Storage**: Content and embeddings stored in PostgreSQL
5. **🔍 Search**: Query using natural language to find similar content
6. **📊 Results**: Get ranked results with similarity scores

## 🏗️ Architecture

```
Audio File → Whisper API → Text → Embedding API → PostgreSQL
                                                      ↓
Query → Embedding API → Vector Search ← pgvector ←──┘
```

## 🔧 Configuration

### Environment Variables

- `OPENAI_API_KEY`: Your OpenAI API key
- `DB_HOST`: PostgreSQL host (AWS RDS configured)
- `DB_USERNAME`: Database username
- `DB_PASSWORD`: Database password
- `DB_NAME`: Database name
- `PORT`: Server port (default: 3000)
- `MAX_FILE_SIZE`: Max upload size in bytes

### Database Schema

```sql
CREATE TABLE documents (
    id SERIAL PRIMARY KEY,
    content TEXT NOT NULL,
    embedding vector(1536),
    filename VARCHAR(255),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX documents_embedding_idx 
ON documents USING ivfflat (embedding vector_cosine_ops);
```

## 🚀 Deployment

The application is ready for deployment with:
- Environment variables configured
- AWS RDS PostgreSQL connection
- Production-ready error handling
- CORS enabled
- File cleanup after processing

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Test thoroughly
5. Submit a pull request

## 📄 License

MIT License - see LICENSE file for details

## 🆘 Support

For issues and questions:
- Create an issue on GitHub
- Check the logs for detailed error messages
- Ensure all environment variables are set correctly

---

**Built with ❤️ using the most cost-effective OpenAI models**
