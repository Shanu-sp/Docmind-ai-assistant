import React, { useState, useEffect, useRef } from 'react';
import Sidebar from './components/Sidebar';
import DocumentViewer from './components/DocumentViewer';
import ChatPanel from './components/ChatPanel';
import DocumentUpload from './components/DocumentUpload';
import AIConfigModal from './components/AIConfigModal';
import LoginModal from './components/LoginModal';
import DeleteConfirmModal from './components/DeleteConfirmModal';
import { useAuth } from './context/useAuth';
import {
  fetchDocuments,
  fetchChatSessions,
  createChatSession,
  deleteChatSession,
  fetchSessionMessages,
  sendChatMessage,
  deleteDocument,
  reanalyzeDocument,
  reindexDocument,
  fetchAIConfig
} from './services/api';
import { X, Loader2, Menu, FileText, MessageSquare, Plus, AlertCircle } from 'lucide-react';

function App() {
  const { isAuthenticated, loading: authLoading } = useAuth();
  const [documents, setDocuments] = useState([]);
  const [activeDocument, setActiveDocument] = useState(null);
  const [chatSessions, setChatSessions] = useState([]);
  const [activeSession, setActiveSession] = useState(null);
  const [messages, setMessages] = useState([]);
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [showConfigModal, setShowConfigModal] = useState(false);
  const [aiConfig, setAiConfig] = useState(null);
  const [sending, setSending] = useState(false);
  const [initialPrompt, setInitialPrompt] = useState('');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState('doc'); // 'doc' | 'chat'
  const [citationTarget, setCitationTarget] = useState(null); // { page, snippet, ts }
  const [workspaceError, setWorkspaceError] = useState('');
  const [pendingDelete, setPendingDelete] = useState(null); // { type: 'document' | 'chat', id, title }
  const [deletingItem, setDeletingItem] = useState(false);
  const activeSessionIdRef = useRef(null);

  // Initial Data Fetching upon User Authentication
  useEffect(() => {
    if (isAuthenticated) {
      loadInitialData();
      loadAIConfig();
    } else {
      activeSessionIdRef.current = null;
      setDocuments([]);
      setChatSessions([]);
      setActiveDocument(null);
      setActiveSession(null);
      setMessages([]);
      setWorkspaceError('');
    }
  }, [isAuthenticated]);

  const loadInitialData = async () => {
    try {
      const docsData = await fetchDocuments();
      const docs = Array.isArray(docsData) ? docsData : (docsData.results || []);
      setDocuments(docs);

      const sessionsData = await fetchChatSessions();
      const sessions = Array.isArray(sessionsData) ? sessionsData : (sessionsData.results || []);
      setChatSessions(sessions);

      // Session Persistence: Restore last selected session or document from localStorage
      const savedSessionId = localStorage.getItem('activeSessionId');
      const savedDocId = localStorage.getItem('activeDocumentId');

      let restoredSession = null;
      let restoredDoc = null;

      if (savedSessionId) {
        restoredSession = sessions.find((s) => String(s.id) === String(savedSessionId));
      }

      if (savedDocId) {
        restoredDoc = docs.find((d) => String(d.id) === String(savedDocId));
      }

      if (restoredSession) {
        handleSelectSession(restoredSession, docs);
      } else if (restoredDoc) {
        handleSelectDocument(restoredDoc, sessions);
      } else if (docs.length > 0) {
        handleSelectDocument(docs[0], sessions);
      }
    } catch (err) {
      console.error('Failed to load initial data:', err);
      setWorkspaceError('Could not load your documents and chats. Please refresh the page.');
    }
  };

  const loadAIConfig = async () => {
    try {
      const config = await fetchAIConfig();
      setAiConfig(config);
    } catch (err) {
      console.error('Failed to load AI config:', err);
    }
  };

  const handleSelectDocument = async (doc, existingSessions = chatSessions) => {
    setActiveDocument(doc);
    setCitationTarget(null);
    localStorage.setItem('activeDocumentId', doc.id);

    // Find existing session for this document
    let session = existingSessions.find((s) => s.document === doc.id);

    if (!session) {
      try {
        session = await createChatSession(doc.id, `Chat: ${doc.title}`);
        setChatSessions((prev) => [session, ...prev]);
      } catch (err) {
        console.error('Failed to create chat session:', err);
        setWorkspaceError('Failed to initialize chat session for this document.');
        return;
      }
    }

    activeSessionIdRef.current = session.id;
    setActiveSession(session);
    localStorage.setItem('activeSessionId', session.id);
    if (session.messages && Array.isArray(session.messages)) {
      setMessages(session.messages);
    } else {
      setMessages([]);
    }
    loadSessionMessages(session.id);
  };

  const handleNewChatSession = async (targetDoc = activeDocument) => {
    try {
      const docId = targetDoc ? targetDoc.id : null;
      const title = targetDoc ? `Chat: ${targetDoc.title}` : 'General AI Chat';
      const newSession = await createChatSession(docId, title);
      setChatSessions((prev) => [newSession, ...prev]);
      activeSessionIdRef.current = newSession.id;
      setActiveSession(newSession);
      localStorage.setItem('activeSessionId', newSession.id);
      setMessages([]);
      setMobileTab('chat');
      setIsMobileMenuOpen(false);
    } catch (err) {
      console.error('Failed to create new chat session:', err);
      setWorkspaceError('Failed to create a new chat session.');
    }
  };

  const handleSelectSession = (session, existingDocs = documents) => {
    activeSessionIdRef.current = session.id;
    setActiveSession(session);
    setCitationTarget(null);
    localStorage.setItem('activeSessionId', session.id);

    // Instant 0ms display from local cache
    if (session.messages && Array.isArray(session.messages)) {
      setMessages(session.messages);
    } else {
      setMessages([]);
    }

    if (session.document) {
      const matchedDoc = existingDocs.find((d) => String(d.id) === String(session.document));
      if (matchedDoc) {
        setActiveDocument(matchedDoc);
        localStorage.setItem('activeDocumentId', matchedDoc.id);
      }
    } else {
      setActiveDocument(null);
      localStorage.removeItem('activeDocumentId');
    }

    loadSessionMessages(session.id);
  };

  const handleCitationClick = ({ page, documentId, snippet }) => {
    if (documentId && (!activeDocument || String(activeDocument.id) !== String(documentId))) {
      const targetDoc = documents.find((d) => String(d.id) === String(documentId));
      if (targetDoc) {
        setActiveDocument(targetDoc);
        localStorage.setItem('activeDocumentId', targetDoc.id);
      }
    }
    if (page || snippet) {
      setCitationTarget({
        page: page || null,
        snippet: snippet || null,
        ts: Date.now()
      });
      // On mobile viewports, automatically jump to document pane
      setMobileTab('doc');
    }
  };

  const loadSessionMessages = async (sessionId) => {
    try {
      const msgs = await fetchSessionMessages(sessionId);
      const messageList = Array.isArray(msgs) ? msgs : (msgs.results || []);
      // Guard against stale async responses after rapid session switching
      if (activeSessionIdRef.current === sessionId) {
        setMessages(messageList);
      }
      // Cache messages inside chatSessions array for instant zero-lag switching
      setChatSessions((prev) =>
        prev.map((s) => (s.id === sessionId ? { ...s, messages: messageList } : s))
      );
    } catch (err) {
      console.error('Failed to load messages:', err);
      if (activeSessionIdRef.current === sessionId) {
        setWorkspaceError('Could not load conversation history for this session.');
      }
    }
  };

  const handleUploadSuccess = async (newDoc) => {
    setShowUploadModal(false);
    const updatedDocs = [newDoc, ...documents];
    setDocuments(updatedDocs);
    await handleSelectDocument(newDoc, chatSessions);
  };

  const handleDeleteDocument = async (docId) => {
    try {
      await deleteDocument(docId);
      const updatedDocs = documents.filter((d) => d.id !== docId);
      setDocuments(updatedDocs);

      // Clean up chat sessions associated with deleted document
      const updatedSessions = chatSessions.filter((s) => s.document !== docId);
      setChatSessions(updatedSessions);

      if (activeDocument && activeDocument.id === docId) {
        if (updatedDocs.length > 0) {
          handleSelectDocument(updatedDocs[0], updatedSessions);
        } else {
          activeSessionIdRef.current = null;
          setActiveDocument(null);
          setActiveSession(null);
          localStorage.removeItem('activeDocumentId');
          localStorage.removeItem('activeSessionId');
          setMessages([]);
        }
      }
    } catch (err) {
      console.error('Failed to delete document:', err);
      setWorkspaceError('Failed to delete document. Please try again.');
    }
  };

  const handleDeleteSession = async (sessionId) => {
    try {
      await deleteChatSession(sessionId);
      const updatedSessions = chatSessions.filter((s) => s.id !== sessionId);
      setChatSessions(updatedSessions);

      if (activeSession && activeSession.id === sessionId) {
        if (updatedSessions.length > 0) {
          handleSelectSession(updatedSessions[0]);
        } else {
          activeSessionIdRef.current = null;
          setActiveSession(null);
          localStorage.removeItem('activeSessionId');
          setMessages([]);
        }
      }
    } catch (err) {
      console.error('Failed to delete chat session:', err);
      setWorkspaceError('Failed to delete chat session. Please try again.');
    }
  };

  const requestDeleteDocument = (docId) => {
    const targetDoc = documents.find((d) => d.id === docId);
    setPendingDelete({
      type: 'document',
      id: docId,
      title: targetDoc?.title || 'Document'
    });
  };

  const requestDeleteSession = (sessionId) => {
    const targetSession = chatSessions.find((s) => s.id === sessionId);
    setPendingDelete({
      type: 'chat',
      id: sessionId,
      title: targetSession?.title || 'Chat Session'
    });
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete || deletingItem) return;
    setDeletingItem(true);
    try {
      if (pendingDelete.type === 'document') {
        await handleDeleteDocument(pendingDelete.id);
      } else {
        await handleDeleteSession(pendingDelete.id);
      }
      setPendingDelete(null);
    } finally {
      setDeletingItem(false);
    }
  };

  const handleReanalyzeDocument = async (docId, focus) => {
    try {
      const updatedDoc = await reanalyzeDocument(docId, focus);
      setActiveDocument(updatedDoc);
      setDocuments((prev) => prev.map((d) => (d.id === docId ? updatedDoc : d)));
    } catch (err) {
      console.error('Failed to reanalyze document:', err);
      throw err;
    }
  };

  const handleReindexDocument = async (docId) => {
    try {
      const updatedDoc = await reindexDocument(docId);
      if (activeDocument && activeDocument.id === docId) {
        setActiveDocument(updatedDoc);
      }
      setDocuments((prev) => prev.map((d) => (d.id === docId ? updatedDoc : d)));
    } catch (err) {
      console.error('Failed to reindex document:', err);
      setWorkspaceError('Vector re-indexing failed for this document.');
    }
  };

  const handleSendMessage = async (content) => {
    setSending(true);
    setInitialPrompt('');
    setWorkspaceError('');

    // Optimistically add user message with unique client marker
    const optimisticId = `opt-${Date.now()}`;
    const tempUserMsg = { _optimisticId: optimisticId, sender: 'user', content, timestamp: new Date().toISOString() };
    setMessages((prev) => [...prev, tempUserMsg]);

    try {
      let currentSession = activeSession;
      if (!currentSession) {
        // Auto-create session on first message
        const docId = activeDocument ? activeDocument.id : null;
        const title = activeDocument ? `Chat: ${activeDocument.title}` : 'General AI Chat';
        currentSession = await createChatSession(docId, title);
        setChatSessions((prev) => [currentSession, ...prev]);
        activeSessionIdRef.current = currentSession.id;
        setActiveSession(currentSession);
        localStorage.setItem('activeSessionId', currentSession.id);
      }

      const targetSessionId = currentSession.id;
      const response = await sendChatMessage(targetSessionId, content);
      if (response.user_message && response.assistant_message) {
        if (activeSessionIdRef.current === targetSessionId) {
          setMessages((prev) => [
            ...prev.filter((m) => m._optimisticId !== optimisticId),
            response.user_message,
            response.assistant_message
          ]);
        }
        setChatSessions((prevSessions) =>
          prevSessions.map((s) => {
            if (s.id !== targetSessionId) return s;
            const baseMsgs = Array.isArray(s.messages) ? s.messages : [];
            return {
              ...s,
              messages: [...baseMsgs, response.user_message, response.assistant_message]
            };
          })
        );
      }
    } catch (err) {
      console.error('Failed to send message:', err);
      const detail = err.response?.data?.error || err.response?.data?.detail;
      const errorMsg = {
        sender: 'assistant',
        content: detail ? `⚠️ ${detail}` : '⚠️ Server is currently spinning up or unreachable. Please try your question again in a moment.',
        timestamp: new Date().toISOString()
      };
      // Roll back unsaved optimistic user message and restore text into input for easy retry
      setMessages((prev) => [
        ...prev.filter((m) => m._optimisticId !== optimisticId),
        errorMsg
      ]);
      setInitialPrompt(content);
    } finally {
      setSending(false);
    }
  };

  const handlePromptChipClick = (promptText) => {
    setMobileTab('chat');
    handleSendMessage(promptText);
  };

  if (authLoading) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-zinc-950 text-zinc-400">
        <Loader2 className="w-8 h-8 animate-spin text-indigo-500" />
      </div>
    );
  }

  return (
    <div className="flex h-[100dvh] w-screen overflow-hidden bg-zinc-950 text-zinc-100 flex-col lg:flex-row">
      {/* Show Auth Modal if not logged in */}
      {!isAuthenticated && <LoginModal />}

      {/* Sidebar Navigation (Desktop persistent + Mobile slide-over drawer) */}
      <Sidebar
        isOpen={isMobileMenuOpen}
        onClose={() => setIsMobileMenuOpen(false)}
        documents={documents}
        activeDocument={activeDocument}
        onSelectDocument={(doc) => {
          handleSelectDocument(doc);
          setMobileTab('doc');
          setIsMobileMenuOpen(false);
        }}
        onNewDocumentClick={() => {
          setShowUploadModal(true);
          setIsMobileMenuOpen(false);
        }}
        chatSessions={chatSessions}
        activeSession={activeSession}
        onSelectSession={(session) => {
          handleSelectSession(session);
          setMobileTab('chat');
          setIsMobileMenuOpen(false);
        }}
        onDeleteDocument={requestDeleteDocument}
        onReindexDocument={handleReindexDocument}
        onDeleteSession={requestDeleteSession}
        onNewChatClick={() => handleNewChatSession(activeDocument)}
        aiConfig={aiConfig}
        onOpenConfigModal={() => {
          setShowConfigModal(true);
          setIsMobileMenuOpen(false);
        }}
      />

      {/* Mobile Top Navigation Header (< lg) */}
      <header className="lg:hidden h-14 bg-zinc-900/90 border-b border-zinc-800/80 px-3 flex items-center justify-between flex-shrink-0 z-30 backdrop-blur-md">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setIsMobileMenuOpen(true)}
            className="p-2 text-zinc-300 hover:text-white hover:bg-zinc-800/80 rounded-xl transition-colors active:scale-95"
            title="Open Menu"
          >
            <Menu className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-1.5">
            <img src="/logo.png" alt="DocMind" className="w-6 h-6 rounded-lg object-cover" />
            <span className="font-semibold text-sm text-zinc-100">DocMind</span>
          </div>
        </div>

        {/* Mobile Tab Segmented Switcher & Quick Upload */}
        <div className="flex items-center gap-2">
          <div className="flex bg-zinc-950 p-0.5 rounded-xl border border-zinc-800 text-xs font-medium">
            <button
              onClick={() => setMobileTab('doc')}
              className={`flex items-center gap-1 px-3 py-1 rounded-lg transition-all ${
                mobileTab === 'doc'
                  ? 'bg-indigo-600 text-white shadow-sm font-semibold'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Doc</span>
            </button>
            <button
              onClick={() => setMobileTab('chat')}
              className={`flex items-center gap-1 px-3 py-1 rounded-lg transition-all ${
                mobileTab === 'chat'
                  ? 'bg-indigo-600 text-white shadow-sm font-semibold'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Chat</span>
            </button>
          </div>

          <button
            onClick={() => setShowUploadModal(true)}
            className="p-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl shadow-sm transition-colors active:scale-95"
            title="Upload Document"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Workspace (Desktop: Side-by-side, Mobile: Switched by mobileTab) */}
      <main className="relative flex flex-1 flex-col lg:flex-row overflow-hidden min-h-0">
        {workspaceError && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-40 max-w-md w-[90%] bg-rose-950/95 border border-rose-700/80 text-rose-200 px-3.5 py-2 rounded-xl shadow-lg flex items-center justify-between gap-2 text-xs backdrop-blur-md">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0" />
              <span className="truncate">{workspaceError}</span>
            </div>
            <button
              type="button"
              onClick={() => setWorkspaceError('')}
              className="text-rose-300 hover:text-white p-0.5 flex-shrink-0"
              aria-label="Dismiss error"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        {/* Document Viewer & Insights Pane */}
        <div className={`flex-1 flex flex-col min-h-0 overflow-hidden ${mobileTab === 'doc' ? 'flex' : 'hidden lg:flex'}`}>
          <DocumentViewer
            document={activeDocument}
            citationTarget={citationTarget}
            onClearTargetPage={() => setCitationTarget(null)}
            onPromptChipClick={handlePromptChipClick}
            onReanalyzeDocument={handleReanalyzeDocument}
          />
        </div>

        {/* Interactive Chat Panel */}
        <div className={`w-full lg:w-[380px] xl:w-[420px] flex flex-col min-h-0 overflow-hidden flex-shrink-0 ${mobileTab === 'chat' ? 'flex' : 'hidden lg:flex'}`}>
          <ChatPanel
            activeSession={activeSession}
            messages={messages}
            onSendMessage={handleSendMessage}
            onCitationClick={handleCitationClick}
            sending={sending}
            initialPrompt={initialPrompt}
            documentTitle={activeDocument?.title}
          />
        </div>
      </main>

      {/* Upload Document Modal */}
      {showUploadModal && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="relative w-full max-w-lg mx-auto">
            <button
              onClick={() => setShowUploadModal(false)}
              className="absolute -top-10 right-0 sm:-top-12 sm:right-0 p-2 text-zinc-400 hover:text-white transition-colors"
            >
              <X className="w-6 h-6" />
            </button>
            <DocumentUpload onUploadSuccess={handleUploadSuccess} />
          </div>
        </div>
      )}

      {/* AI Key Configuration Modal */}
      <AIConfigModal
        isOpen={showConfigModal}
        onClose={() => setShowConfigModal(false)}
        currentConfig={aiConfig}
        onConfigUpdated={loadAIConfig}
      />

      {/* Delete Confirmation Modal (Documents & Chat Sessions) */}
      <DeleteConfirmModal
        isOpen={Boolean(pendingDelete)}
        onClose={() => !deletingItem && setPendingDelete(null)}
        onConfirm={handleConfirmDelete}
        itemType={pendingDelete?.type}
        itemTitle={pendingDelete?.title}
        deleting={deletingItem}
      />
    </div>
  );
}

export default App;
