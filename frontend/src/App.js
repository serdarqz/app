import React, { useState, useEffect, useRef } from "react";
import "@/App.css";
import axios from "axios";
import ReactMarkdown from 'react-markdown';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { vscDarkPlus } from 'react-syntax-highlighter/dist/esm/styles/prism';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

function App() {
  const [conversations, setConversations] = useState([]);
  const [currentConversation, setCurrentConversation] = useState(null);
  const [messages, setMessages] = useState([]);
  const [inputMessage, setInputMessage] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [showSidebar, setShowSidebar] = useState(true);
  const [editingTitle, setEditingTitle] = useState(null);
  const [newTitle, setNewTitle] = useState("");
  const messagesEndRef = useRef(null);

  // Konuşmaları yükle
  useEffect(() => {
    loadConversations();
  }, []);

  // Mesajları kaydır
  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  const loadConversations = async () => {
    try {
      const response = await axios.get(`${API}/conversations`);
      setConversations(response.data);
    } catch (error) {
      console.error("Konuşmalar yüklenemedi:", error);
    }
  };

  const loadConversation = async (conversationId) => {
    try {
      const response = await axios.get(`${API}/conversations/${conversationId}`);
      setCurrentConversation(response.data);
      setMessages(response.data.messages || []);
    } catch (error) {
      console.error("Konuşma yüklenemedi:", error);
    }
  };

  const createNewConversation = async () => {
    try {
      const response = await axios.post(`${API}/conversations`, {
        title: "Yeni Sohbet"
      });
      await loadConversations();
      setCurrentConversation(response.data);
      setMessages([]);
    } catch (error) {
      console.error("Yeni konuşma oluşturulamadı:", error);
    }
  };

  const deleteConversation = async (conversationId, e) => {
    e.stopPropagation();
    if (!window.confirm("Bu konuşmayı silmek istediğinize emin misiniz?")) return;
    
    try {
      await axios.delete(`${API}/conversations/${conversationId}`);
      await loadConversations();
      if (currentConversation?.id === conversationId) {
        setCurrentConversation(null);
        setMessages([]);
      }
    } catch (error) {
      console.error("Konuşma silinemedi:", error);
    }
  };

  const updateConversationTitle = async (conversationId) => {
    try {
      await axios.patch(`${API}/conversations/${conversationId}`, {
        title: newTitle
      });
      await loadConversations();
      if (currentConversation?.id === conversationId) {
        setCurrentConversation({...currentConversation, title: newTitle});
      }
      setEditingTitle(null);
      setNewTitle("");
    } catch (error) {
      console.error("Başlık güncellenemedi:", error);
    }
  };

  const sendSuggestion = async (message) => {
    // Eğer konuşma yoksa yeni bir tane oluştur
    let convId = currentConversation?.id;
    if (!convId) {
      const response = await axios.post(`${API}/conversations`, {
        title: message.slice(0, 50)
      });
      convId = response.data.id;
      setCurrentConversation(response.data);
      await loadConversations();
    }

    const userMsg = {
      id: Date.now().toString(),
      role: "user",
      content: message,
      timestamp: new Date().toISOString()
    };

    setMessages(prev => [...prev, userMsg]);
    setIsLoading(true);

    try {
      const response = await axios.post(
        `${API}/conversations/${convId}/messages`,
        { content: message }
      );

      setMessages(prev => [
        ...prev.slice(0, -1),
        response.data.user_message,
        response.data.ai_message
      ]);
    } catch (error) {
      console.error("Mesaj gönderilemedi:", error);
      setMessages(prev => [...prev, {
        id: Date.now().toString(),
        role: "assistant",
        content: "Üzgünüm, bir hata oluştu. Lütfen tekrar deneyin.",
        timestamp: new Date().toISOString()
      }]);
    } finally {
      setIsLoading(false);
    }
  };

  const sendMessage = async (e) => {
    e.preventDefault();
    if (!inputMessage.trim() || isLoading) return;

    // Eğer konuşma yoksa yeni bir tane oluştur
    let convId = currentConversation?.id;
    if (!convId) {
      const response = await axios.post(`${API}/conversations`, {
        title: inputMessage.slice(0, 50)
      });
      convId = response.data.id;
      setCurrentConversation(response.data);
      await loadConversations();
    }

    const userMsg = {
      id: Date.now().toString(),
      role: "user",
      content: inputMessage,
      timestamp: new Date().toISOString()
    };

    setMessages(prev => [...prev, userMsg]);
    setInputMessage("");
    setIsLoading(true);

    try {
      const response = await axios.post(
        `${API}/conversations/${convId}/messages`,
        { content: inputMessage }
      );

      // AI yanıtını ekle
      setMessages(prev => [
        ...prev.slice(0, -1),
        response.data.user_message,
        response.data.ai_message
      ]);
    } catch (error) {
      console.error("Mesaj gönderilemedi:", error);
      setMessages(prev => [...prev, {
        id: Date.now().toString(),
        role: "assistant",
        content: "Üzgünüm, bir hata oluştu. Lütfen tekrar deneyin.",
        timestamp: new Date().toISOString()
      }]);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="app-container" data-testid="kizil-elma-ai-app">
      {/* Sidebar */}
      <div className={`sidebar ${showSidebar ? 'open' : 'closed'}`} data-testid="sidebar">
        <div className="sidebar-header">
          <h1 className="app-title" data-testid="app-title">🍎 Kızıl Elma AI</h1>
          <button 
            className="new-chat-btn" 
            onClick={createNewConversation}
            data-testid="new-chat-button"
          >
            + Yeni Sohbet
          </button>
        </div>
        
        <div className="conversations-list" data-testid="conversations-list">
          {conversations.map(conv => (
            <div
              key={conv.id}
              className={`conversation-item ${currentConversation?.id === conv.id ? 'active' : ''}`}
              onClick={() => loadConversation(conv.id)}
              data-testid={`conversation-${conv.id}`}
            >
              {editingTitle === conv.id ? (
                <input
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  onBlur={() => updateConversationTitle(conv.id)}
                  onKeyPress={(e) => e.key === 'Enter' && updateConversationTitle(conv.id)}
                  autoFocus
                  className="edit-title-input"
                  data-testid="edit-title-input"
                  onClick={(e) => e.stopPropagation()}
                />
              ) : (
                <>
                  <span className="conversation-title" data-testid="conversation-title">{conv.title}</span>
                  <div className="conversation-actions">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingTitle(conv.id);
                        setNewTitle(conv.title);
                      }}
                      className="edit-btn"
                      data-testid="edit-conversation-button"
                      title="Düzenle"
                    >
                      ✏️
                    </button>
                    <button
                      onClick={(e) => deleteConversation(conv.id, e)}
                      className="delete-btn"
                      data-testid="delete-conversation-button"
                      title="Sil"
                    >
                      🗑️
                    </button>
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Toggle Sidebar Button */}
      <button 
        className="toggle-sidebar-btn" 
        onClick={() => setShowSidebar(!showSidebar)}
        data-testid="toggle-sidebar-button"
      >
        {showSidebar ? '◀' : '▶'}
      </button>

      {/* Chat Area */}
      <div className="chat-container" data-testid="chat-container">
        {currentConversation || messages.length > 0 ? (
          <>
            <div className="messages-area" data-testid="messages-area">
              {messages.map((msg, index) => (
                <div 
                  key={msg.id || index} 
                  className={`message ${msg.role}`}
                  data-testid={`message-${msg.role}`}
                >
                  <div className="message-avatar">
                    {msg.role === 'user' ? '👤' : '🍎'}
                  </div>
                  <div className="message-content">
                    <ReactMarkdown
                      children={msg.content}
                      components={{
                        code({node, inline, className, children, ...props}) {
                          const match = /language-(\w+)/.exec(className || '');
                          return !inline && match ? (
                            <SyntaxHighlighter
                              children={String(children).replace(/\n$/, '')}
                              style={vscDarkPlus}
                              language={match[1]}
                              PreTag="div"
                              {...props}
                            />
                          ) : (
                            <code className={className} {...props}>
                              {children}
                            </code>
                          );
                        }
                      }}
                    />
                  </div>
                </div>
              ))}
              {isLoading && (
                <div className="message assistant" data-testid="loading-indicator">
                  <div className="message-avatar">🍎</div>
                  <div className="message-content loading">
                    <span className="dot"></span>
                    <span className="dot"></span>
                    <span className="dot"></span>
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            <form className="input-area" onSubmit={sendMessage} data-testid="message-form">
              <input
                type="text"
                value={inputMessage}
                onChange={(e) => setInputMessage(e.target.value)}
                placeholder="Mesajınızı yazın..."
                disabled={isLoading}
                className="message-input"
                data-testid="message-input"
              />
              <button 
                type="submit" 
                disabled={isLoading || !inputMessage.trim()}
                className="send-btn"
                data-testid="send-button"
              >
                ➤
              </button>
            </form>
          </>
        ) : (
          <div className="welcome-screen" data-testid="welcome-screen">
            <div className="welcome-content">
              <h1 className="welcome-title">🍎 Kızıl Elma AI</h1>
              <p className="welcome-subtitle">Size nasıl yardımcı olabilirim?</p>
              <div className="suggestions">
                <button 
                  className="suggestion-btn" 
                  onClick={async () => {
                    const message = "Merhaba! Bana kendini tanıt.";
                    setInputMessage(message);
                    // Auto send after a short delay
                    setTimeout(() => {
                      const form = document.querySelector('[data-testid="message-form"]');
                      if (form) form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
                    }, 100);
                  }}
                >
                  👋 Merhaba de
                </button>
                <button 
                  className="suggestion-btn" 
                  onClick={async () => {
                    const message = "Python ile bir web scraper nasıl yazılır?";
                    setInputMessage(message);
                    setTimeout(() => {
                      const form = document.querySelector('[data-testid="message-form"]');
                      if (form) form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
                    }, 100);
                  }}
                >
                  💻 Kod yardımı
                </button>
                <button 
                  className="suggestion-btn" 
                  onClick={async () => {
                    const message = "Günümüzdeki yapay zeka gelişmeleri neler?";
                    setInputMessage(message);
                    setTimeout(() => {
                      const form = document.querySelector('[data-testid="message-form"]');
                      if (form) form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
                    }, 100);
                  }}
                >
                  🤖 Yapay zeka
                </button>
                <button 
                  className="suggestion-btn" 
                  onClick={async () => {
                    const message = "Bana ilginç bir bilgi anlat.";
                    setInputMessage(message);
                    setTimeout(() => {
                      const form = document.querySelector('[data-testid="message-form"]');
                      if (form) form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
                    }, 100);
                  }}
                >
                  💡 İlginç bilgi
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default App;
