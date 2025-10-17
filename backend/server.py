from fastapi import FastAPI, APIRouter, HTTPException
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field, ConfigDict
from typing import List, Optional
import uuid
from datetime import datetime, timezone
from emergentintegrations.llm.chat import LlmChat, UserMessage


ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

# Create the main app without a prefix
app = FastAPI()

# Create a router with the /api prefix
api_router = APIRouter(prefix="/api")


# Define Models
class Message(BaseModel):
    model_config = ConfigDict(extra="ignore")
    
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    role: str  # "user" or "assistant"
    content: str
    timestamp: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class Conversation(BaseModel):
    model_config = ConfigDict(extra="ignore")
    
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    title: str
    messages: List[Message] = []
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class ConversationCreate(BaseModel):
    title: str = "Yeni Sohbet"


class MessageCreate(BaseModel):
    content: str


class ConversationUpdate(BaseModel):
    title: str


# Routes
@api_router.get("/")
async def root():
    return {"message": "Kızıl Elma AI'ya Hoş Geldiniz!"}


@api_router.post("/conversations", response_model=Conversation)
async def create_conversation(input: ConversationCreate):
    """Yeni bir konuşma oluştur"""
    conversation = Conversation(title=input.title)
    
    doc = conversation.model_dump()
    doc['created_at'] = doc['created_at'].isoformat()
    doc['updated_at'] = doc['updated_at'].isoformat()
    doc['messages'] = []
    
    await db.conversations.insert_one(doc)
    return conversation


@api_router.get("/conversations", response_model=List[Conversation])
async def get_conversations():
    """Tüm konuşmaları getir"""
    conversations = await db.conversations.find({}, {"_id": 0}).sort("updated_at", -1).to_list(1000)
    
    for conv in conversations:
        conv['created_at'] = datetime.fromisoformat(conv['created_at'])
        conv['updated_at'] = datetime.fromisoformat(conv['updated_at'])
        
        # Convert message timestamps
        for msg in conv.get('messages', []):
            if isinstance(msg.get('timestamp'), str):
                msg['timestamp'] = datetime.fromisoformat(msg['timestamp'])
    
    return conversations


@api_router.get("/conversations/{conversation_id}", response_model=Conversation)
async def get_conversation(conversation_id: str):
    """Belirli bir konuşmayı getir"""
    conversation = await db.conversations.find_one({"id": conversation_id}, {"_id": 0})
    
    if not conversation:
        raise HTTPException(status_code=404, detail="Konuşma bulunamadı")
    
    conversation['created_at'] = datetime.fromisoformat(conversation['created_at'])
    conversation['updated_at'] = datetime.fromisoformat(conversation['updated_at'])
    
    for msg in conversation.get('messages', []):
        if isinstance(msg.get('timestamp'), str):
            msg['timestamp'] = datetime.fromisoformat(msg['timestamp'])
    
    return conversation


@api_router.patch("/conversations/{conversation_id}", response_model=Conversation)
async def update_conversation(conversation_id: str, input: ConversationUpdate):
    """Konuşma başlığını güncelle"""
    result = await db.conversations.update_one(
        {"id": conversation_id},
        {"$set": {
            "title": input.title,
            "updated_at": datetime.now(timezone.utc).isoformat()
        }}
    )
    
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Konuşma bulunamadı")
    
    return await get_conversation(conversation_id)


@api_router.delete("/conversations/{conversation_id}")
async def delete_conversation(conversation_id: str):
    """Konuşmayı sil"""
    result = await db.conversations.delete_one({"id": conversation_id})
    
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Konuşma bulunamadı")
    
    return {"message": "Konuşma silindi"}


@api_router.post("/conversations/{conversation_id}/messages")
async def send_message(conversation_id: str, input: MessageCreate):
    """Mesaj gönder ve AI yanıtı al"""
    # Konuşmayı getir
    conversation = await db.conversations.find_one({"id": conversation_id}, {"_id": 0})
    
    if not conversation:
        raise HTTPException(status_code=404, detail="Konuşma bulunamadı")
    
    # Kullanıcı mesajını oluştur
    user_message = Message(
        role="user",
        content=input.content
    )
    
    # Mesaj geçmişini hazırla
    messages = conversation.get('messages', [])
    
    # AI'dan yanıt al
    try:
        # LlmChat initialize et
        chat = LlmChat(
            api_key=os.environ.get('EMERGENT_LLM_KEY'),
            session_id=conversation_id,
            system_message="Sen Kızıl Elma AI'sın. Türkçe konuşan, yardımcı, dostça ve bilgili bir yapay zeka asistanısın. Kullanıcılara her konuda yardımcı olmaya çalış."
        ).with_model("openai", "gpt-4o")
        
        # UserMessage oluştur
        user_msg = UserMessage(text=input.content)
        
        # Yanıt al
        ai_response = await chat.send_message(user_msg)
        
        # AI mesajını oluştur
        ai_message = Message(
            role="assistant",
            content=ai_response
        )
        
    except Exception as e:
        logging.error(f"AI yanıt hatası: {str(e)}")
        ai_message = Message(
            role="assistant",
            content=f"Üzgünüm, bir hata oluştu: {str(e)}"
        )
    
    # Mesajları ekle
    messages.append(user_message.model_dump())
    messages.append(ai_message.model_dump())
    
    # Convert timestamps to ISO strings
    for msg in messages:
        if isinstance(msg.get('timestamp'), datetime):
            msg['timestamp'] = msg['timestamp'].isoformat()
    
    # Veritabanını güncelle
    await db.conversations.update_one(
        {"id": conversation_id},
        {
            "$set": {
                "messages": messages,
                "updated_at": datetime.now(timezone.utc).isoformat()
            }
        }
    )
    
    return {
        "user_message": user_message.model_dump(),
        "ai_message": ai_message.model_dump()
    }


@api_router.delete("/conversations/{conversation_id}/messages/{message_id}")
async def delete_message(conversation_id: str, message_id: str):
    """Belirli bir mesajı sil"""
    conversation = await db.conversations.find_one({"id": conversation_id}, {"_id": 0})
    
    if not conversation:
        raise HTTPException(status_code=404, detail="Konuşma bulunamadı")
    
    messages = conversation.get('messages', [])
    messages = [msg for msg in messages if msg['id'] != message_id]
    
    await db.conversations.update_one(
        {"id": conversation_id},
        {
            "$set": {
                "messages": messages,
                "updated_at": datetime.now(timezone.utc).isoformat()
            }
        }
    )
    
    return {"message": "Mesaj silindi"}


# Include the router in the main app
app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
)

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
