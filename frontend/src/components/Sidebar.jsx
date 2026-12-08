import React, { useState } from 'react';
import { FileText, Plus, MessageSquare, Trash2, FileCode, FileSpreadsheet, LogOut, X, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/useAuth';
import LogoutConfirmModal from './LogoutConfirmModal';

export default function Sidebar({
  isOpen = false,
  onClose,
  documents = [],
  activeDocument = null,
  onSelectDocument,
  onNewDocumentClick,
  chatSessions = [],
  activeSession = null,
  onSelectSession,
  onDeleteDocument,
  onReindexDocument,
  onDeleteSession,
  onNewChatClick,
  aiConfig = null,
  onOpenConfigModal
}) {
  const { user, logout } = useAuth();
  const [showLogoutModal, setShowLogoutModal] = useState(false);

  const getFileIcon = (fileType) => {
    const ext = (fileType || '').toLowerCase();
    if (ext === 'pdf') return <FileText className="w-4 h-4 text-rose-400 flex-shrink-0" />;
    if (ext === 'docx') return <FileSpreadsheet className="w-4 h-4 text-blue-400 flex-shrink-0" />;
    return <FileCode className="w-4 h-4 text-emerald-400 flex-shrink-0" />;
  };

  return (
    <>
      {/* Mobile Backdrop Overlay */}
      {isOpen && (
        <div
          className="fixed inset-0 bg-black/70 backdrop-blur-sm z-40 lg:hidden transition-opacity"
          onClick={onClose}
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 w-72 bg-zinc-950 border-r border-zinc-800/80 flex flex-col h-full lg:h-screen transition-transform duration-300 ease-in-out lg:static lg:translate-x-0 flex-shrink-0 ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Brand Header */}
        <div className="p-4 border-b border-zinc-800/80 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <img
              src="/logo.png"
              alt="DocMind Logo"
              className="w-9 h-9 rounded-xl object-cover border border-zinc-700/60 shadow-md shadow-indigo-500/10"
            />
            <div>
              <h1 className="font-semibold text-zinc-100 tracking-tight leading-none text-base">DocMind</h1>
              <span className="text-[10px] text-indigo-400 font-medium tracking-wide">AI DOCUMENT WORKSPACE</span>
            </div>
          </div>

          {/* Close button on mobile */}
          {onClose && (
            <button
              onClick={onClose}
              className="p-1.5 text-zinc-400 hover:text-white rounded-lg lg:hidden transition-colors"
              title="Close Menu"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

      {/* New Document Button */}
      <div className="p-3">
        <button
          onClick={onNewDocumentClick}
          className="w-full flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium py-2.5 px-4 rounded-xl transition-all shadow-lg shadow-indigo-600/20 active:scale-[0.98]"
        >
          <Plus className="w-4 h-4" />
          <span>Upload Document</span>
        </button>
      </div>

      {/* Documents & Sessions Scroll Area */}
      <div className="flex-1 overflow-y-auto px-3 py-2 space-y-6">
        {/* Documents Section */}
        <div>
          <div className="text-[11px] font-semibold text-zinc-400 px-2 pb-2 uppercase tracking-wider flex items-center justify-between">
            <span>Documents ({documents.length})</span>
          </div>

          {documents.length === 0 ? (
            <p className="text-xs text-zinc-400 px-2 py-3 italic">No documents uploaded yet.</p>
          ) : (
            <div className="space-y-1">
              {documents.map((doc) => {
                const isActive = activeDocument && activeDocument.id === doc.id;
                return (
                  <div
                    key={doc.id}
                    onClick={() => onSelectDocument(doc)}
                    className={`group flex items-center justify-between px-2.5 py-2 text-xs rounded-xl cursor-pointer transition-all ${
                      isActive
                        ? 'bg-zinc-800/90 text-zinc-100 font-medium border border-zinc-700/60 shadow-sm'
                        : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/80'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 pr-2">
                      {getFileIcon(doc.file_type)}
                      <span className="truncate">{doc.title}</span>
                      {doc.indexing_status === 'failed' && (
                        <span
                          className="w-1.5 h-1.5 rounded-full bg-rose-400 flex-shrink-0"
                          title="Vector indexing failed"
                        />
                      )}
                      {doc.indexing_status === 'indexing' && (
                        <span
                          className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse flex-shrink-0"
                          title="Indexing vectors..."
                        />
                      )}
                      {doc.indexing_status === 'ready' && (
                        <span
                          className="w-1.5 h-1.5 rounded-full bg-emerald-400/80 flex-shrink-0"
                          title="RAG vectors ready"
                        />
                      )}
                    </div>

                    <div className="flex items-center gap-0.5 flex-shrink-0">
                      {onReindexDocument && doc.indexing_status && doc.indexing_status !== 'ready' && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onReindexDocument(doc.id);
                          }}
                          className="p-1 text-amber-400 hover:text-amber-300 transition-colors rounded-md hover:bg-zinc-700/50"
                          title="Retry Vector Indexing"
                        >
                          <RefreshCw className="w-3 h-3" />
                        </button>
                      )}
                      {onDeleteDocument && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteDocument(doc.id);
                          }}
                          className="opacity-75 lg:opacity-0 lg:group-hover:opacity-100 p-1 hover:text-rose-400 text-zinc-400 transition-opacity rounded-md hover:bg-zinc-700/50"
                          title="Delete Document"
                          aria-label={`Delete ${doc.title}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Chat Sessions Section */}
        <div>
          <div className="text-[11px] font-semibold text-zinc-400 px-2 pb-2 uppercase tracking-wider flex items-center justify-between">
            <span>Chat Sessions ({chatSessions.length})</span>
            {onNewChatClick && (
              <button
                type="button"
                onClick={onNewChatClick}
                className="inline-flex items-center gap-1 text-[10px] font-semibold text-indigo-400 hover:text-indigo-300 bg-indigo-500/10 hover:bg-indigo-500/20 px-2 py-0.5 rounded-md border border-indigo-500/20 transition-colors normal-case"
                title={activeDocument ? `Start a new chat on ${activeDocument.title}` : 'Start a new General AI Chat'}
              >
                <Plus className="w-3 h-3" />
                <span>New Chat</span>
              </button>
            )}
          </div>

          {chatSessions.length === 0 ? (
            <p className="text-xs text-zinc-400 px-2 py-3 italic">No active conversations.</p>
          ) : (
            <div className="space-y-1">
              {chatSessions.map((session) => {
                const isActive = activeSession && activeSession.id === session.id;
                return (
                  <div
                    key={session.id}
                    onClick={() => onSelectSession(session)}
                    className={`group flex items-center justify-between px-2.5 py-2 text-xs rounded-xl cursor-pointer transition-all ${
                      isActive
                        ? 'bg-indigo-600/15 text-indigo-300 font-medium border border-indigo-500/30'
                        : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/80'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 pr-2">
                      <MessageSquare className={`w-3.5 h-3.5 flex-shrink-0 ${isActive ? 'text-indigo-400' : 'text-zinc-400'}`} />
                      <span className="truncate">{session.title}</span>
                    </div>

                    {onDeleteSession && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteSession(session.id);
                        }}
                        className="opacity-75 lg:opacity-0 lg:group-hover:opacity-100 p-1 hover:text-rose-400 text-zinc-400 transition-opacity rounded-md hover:bg-zinc-700/50"
                        title="Delete Chat Session"
                        aria-label={`Delete ${session.title}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* User Profile & Config Footer */}
      <div className="p-3 border-t border-zinc-800/80 bg-zinc-950 space-y-2">
        {/* User Card */}
        {user && (
          <div className="flex items-center justify-between p-2 bg-zinc-900/90 rounded-xl border border-zinc-800/80">
            <div className="flex items-center gap-2 min-w-0 pr-1">
              {user.picture ? (
                <img src={user.picture} alt={user.name} className="w-7 h-7 rounded-full border border-zinc-700 object-cover" />
              ) : (
                <div className="w-7 h-7 rounded-full bg-indigo-600/30 border border-indigo-500/40 text-indigo-300 flex items-center justify-center text-xs font-bold">
                  {(user.name || user.email || 'U')[0].toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <p className="text-xs font-semibold text-zinc-200 truncate">{user.name || user.username}</p>
                <p className="text-[10px] text-zinc-500 truncate">{user.email}</p>
              </div>
            </div>
            <button
              onClick={() => setShowLogoutModal(true)}
              className="p-1.5 hover:bg-zinc-800 text-zinc-400 hover:text-rose-400 rounded-lg transition-colors"
              title="Sign Out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* AI Engine Status & Admin Config */}
        <div className="w-full flex items-center justify-between p-2.5 bg-zinc-900/80 border border-zinc-800 rounded-xl text-xs">
          <div className="flex items-center gap-2 min-w-0 pr-2">
            <span className={`w-2 h-2 rounded-full flex-shrink-0 ${aiConfig?.has_api_key ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`} />
            <span className="text-zinc-300 font-medium truncate">
              {(user?.is_staff || aiConfig?.is_admin)
                ? (aiConfig?.mode || 'Gemini 3-Key Pool')
                : (aiConfig?.has_api_key ? 'DocMind AI Engine' : 'DocMind AI (Offline)')}
            </span>
          </div>
          {(user?.is_staff || aiConfig?.is_admin) && (
            <button
              onClick={onOpenConfigModal}
              className="text-[10px] text-indigo-400 hover:text-indigo-300 font-semibold px-2 py-0.5 rounded bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/20 transition-colors flex-shrink-0"
              title="Admin AI Key Configuration"
            >
              Config
            </button>
          )}
        </div>
      </div>

      {/* Logout Confirmation Dialog */}
      <LogoutConfirmModal
        isOpen={showLogoutModal}
        onClose={() => setShowLogoutModal(false)}
        onConfirm={logout}
      />
    </aside>
  </>
  );
}
