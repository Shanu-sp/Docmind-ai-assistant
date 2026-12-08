import React, { useState, useEffect, useRef } from 'react';
import { Send, Bot, User, Loader2, Sparkles, Copy, Check, BookOpen, ExternalLink } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

export default function ChatPanel({
  activeSession,
  messages = [],
  onSendMessage,
  onCitationClick,
  sending = false,
  initialPrompt = '',
  documentTitle = ''
}) {
  const [input, setInput] = useState('');
  const [copiedIdx, setCopiedIdx] = useState(null);
  const messagesEndRef = useRef(null);
  const copyTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleCopyMessage = async (text, idx) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setCopiedIdx(idx);
        if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
        copyTimerRef.current = setTimeout(() => setCopiedIdx(null), 1800);
      }
    } catch (err) {
      console.error('Failed to copy message:', err);
    }
  };

  useEffect(() => {
    if (initialPrompt) {
      setInput(initialPrompt);
    }
  }, [initialPrompt]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  const handleSubmit = (e) => {
    e?.preventDefault();
    if (!input.trim() || sending) return;
    onSendMessage(input.trim());
    setInput('');
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  // Sanitizes citation snippet text for clean presentation
  const sanitizeSnippet = (text) => {
    if (!text) return '';
    return text
      .replace(/^[\s•\-*#|]+/, '') // strip leading bullet symbols
      .replace(/[\s\n\r]+/g, ' ')   // collapse whitespace & newlines
      .trim();
  };

  // Converts in-text citation patterns like [Source 1 (Page 2)] into markdown links
  // which will be rendered as interactive clickable citation pill badges.
  const formatMessageContentWithCitations = (content) => {
    if (!content) return '';
    return content
      .replace(/\[Source\s+(\d+)\s*\((?:Page\s*)?(\d+)\)\]/gi, '[Page $2](#jump-page-$2-$1)')
      .replace(/\[Source\s+(\d+)\]/gi, '[Source $1](#jump-source-$1)');
  };

  return (
    <div className="w-full lg:w-[380px] xl:w-[420px] bg-zinc-950 flex flex-col h-full lg:h-screen lg:border-l border-zinc-800/80">
      {/* Chat Session Header */}
      <div className="h-16 border-b border-zinc-800/80 px-4 sm:px-5 flex items-center justify-between bg-zinc-900/40 backdrop-blur-md flex-shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src="/logo.png"
            alt="DocMind Logo"
            className="w-8 h-8 rounded-xl object-cover border border-zinc-700/60 shadow-sm flex-shrink-0"
          />
          <div className="min-w-0">
            <h2 className="text-xs font-semibold text-zinc-100 truncate">
              {activeSession ? activeSession.title : 'DocMind AI Assistant'}
            </h2>
            <p className="text-[10px] text-zinc-400 truncate">
              {documentTitle ? `Context: ${documentTitle}` : 'Context-aware Q&A'}
            </p>
          </div>
        </div>
      </div>

      {/* Message History Stream */}
      <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-4">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-6 text-zinc-500 space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 flex items-center justify-center">
              <Sparkles className="w-6 h-6" />
            </div>
            <h4 className="text-sm font-medium text-zinc-300">Ask DocMind Anything</h4>
            <p className="text-xs text-zinc-500 max-w-xs leading-relaxed">
              Ask questions about key findings, request summaries, or clarify technical terms from your document.
            </p>
            <div className="flex flex-col gap-2 pt-2 w-full max-w-xs">
              <button
                onClick={() => onSendMessage && onSendMessage("Summarize the key points of this document.")}
                className="text-xs text-left p-2.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-xl text-zinc-300 transition-colors flex items-center gap-2"
              >
                <Sparkles className="w-3.5 h-3.5 text-indigo-400 flex-shrink-0" />
                <span>Summarize key points</span>
              </button>
              <button
                onClick={() => onSendMessage && onSendMessage("What are the main action items or recommendations?")}
                className="text-xs text-left p-2.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-xl text-zinc-300 transition-colors flex items-center gap-2"
              >
                <Sparkles className="w-3.5 h-3.5 text-indigo-400 flex-shrink-0" />
                <span>List main action items</span>
              </button>
            </div>
          </div>
        ) : (
          messages.map((msg, idx) => {
            const isUser = msg.sender === 'user';
            return (
              <div
                key={idx}
                className={`flex gap-3 text-xs ${isUser ? 'flex-row-reverse' : 'flex-row'}`}
              >
                <div
                  className={`w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0 text-white ${
                    isUser
                      ? 'bg-zinc-800 text-zinc-300 border border-zinc-700'
                      : 'bg-indigo-600/20 text-indigo-400 border border-indigo-500/30'
                  }`}
                >
                  {isUser ? <User className="w-3.5 h-3.5" /> : <Bot className="w-3.5 h-3.5" />}
                </div>

                <div
                  className={`relative group rounded-2xl p-3.5 max-w-[85%] leading-relaxed ${
                    isUser
                      ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/10'
                      : 'bg-zinc-900 border border-zinc-800 text-zinc-200 shadow-sm'
                  }`}
                >
                  {isUser ? (
                    <p className="whitespace-pre-wrap">{msg.content}</p>
                  ) : (
                    <>
                      <div className="prose prose-invert prose-xs max-w-none space-y-2 select-text">
                        <ReactMarkdown
                          remarkPlugins={[remarkGfm]}
                          components={{
                            a: ({ href, children, ...props }) => {
                              if (href && href.startsWith('#jump-page-')) {
                                const parts = href.replace('#jump-page-', '').split('-');
                                const pageNum = parseInt(parts[0], 10);
                                const sourceNum = parts[1] ? parseInt(parts[1], 10) : null;
                                const matched = (msg.citations || []).find(
                                  (c) => (sourceNum && Number(c.source_id) === sourceNum) || Number(c.page_number) === pageNum
                                );
                                return (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.preventDefault();
                                      if (onCitationClick) {
                                        onCitationClick({
                                          page: pageNum,
                                          documentId: matched?.document_id,
                                          snippet: matched?.snippet
                                        });
                                      }
                                    }}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 mx-0.5 text-[11px] font-semibold text-emerald-300 bg-emerald-950/80 hover:bg-emerald-900 border border-emerald-700/60 rounded-md cursor-pointer transition-all active:scale-95 shadow-sm align-baseline"
                                    title={`Click to jump to Page ${pageNum} in viewer`}
                                  >
                                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
                                    <span>{children}</span>
                                  </button>
                                );
                              }
                              if (href && href.startsWith('#jump-source-')) {
                                const sourceNum = parseInt(href.replace('#jump-source-', ''), 10);
                                const matched = (msg.citations || []).find(
                                  (c) => Number(c.source_id) === sourceNum
                                );
                                const targetPage = matched?.page_number || null;
                                return (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.preventDefault();
                                      if (onCitationClick && matched) {
                                        onCitationClick({
                                          page: targetPage,
                                          documentId: matched.document_id,
                                          snippet: matched.snippet
                                        });
                                      }
                                    }}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 mx-0.5 text-[11px] font-semibold text-emerald-300 bg-emerald-950/80 hover:bg-emerald-900 border border-emerald-700/60 rounded-md cursor-pointer transition-all active:scale-95 shadow-sm align-baseline"
                                    title={
                                      targetPage
                                        ? `Source ${sourceNum} (Page ${targetPage}) — Click to jump in viewer`
                                        : `Source ${sourceNum}`
                                    }
                                  >
                                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
                                    <span>{targetPage ? `Page ${targetPage}` : children}</span>
                                  </button>
                                );
                              }
                              return (
                                <a
                                  href={href}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-indigo-400 hover:underline"
                                  {...props}
                                >
                                  {children}
                                </a>
                              );
                            }
                          }}
                        >
                          {formatMessageContentWithCitations(msg.content)}
                        </ReactMarkdown>
                      </div>

                      {/* Document Sources Bar (Clean Enterprise UI) */}
                      {msg.citations && Array.isArray(msg.citations) && msg.citations.length > 0 && (
                        <div className="mt-3 pt-2.5 border-t border-zinc-800/80">
                          <div className="flex items-center justify-between gap-1 mb-2">
                            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-300">
                              <BookOpen className="w-3.5 h-3.5 text-emerald-400" />
                              <span>Document Sources</span>
                              <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-emerald-950/80 text-emerald-300 border border-emerald-800/60 rounded-full">
                                {msg.citations.length} verified
                              </span>
                            </div>
                            <span className="text-[10px] text-zinc-500 hidden sm:inline">Click to jump in viewer</span>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {msg.citations.map((citation, cIdx) => {
                              const cleanSnippet = sanitizeSnippet(citation.snippet);
                              const pageNum = citation.page_number;
                              const pageLabel = pageNum ? `Page ${pageNum}` : `Source ${citation.source_id || cIdx + 1}`;
                              const showDocTitle = citation.document_title && activeSession && !activeSession.document;
                              return (
                                <button
                                  key={cIdx}
                                  type="button"
                                  onClick={() => {
                                    if (onCitationClick) {
                                      onCitationClick({
                                        page: pageNum,
                                        documentId: citation.document_id,
                                        snippet: cleanSnippet
                                      });
                                    }
                                  }}
                                  className="group/pill inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-emerald-300 bg-zinc-900/90 hover:bg-emerald-950/70 border border-zinc-700/60 hover:border-emerald-600/70 rounded-lg transition-all text-left cursor-pointer active:scale-95 shadow-sm max-w-full"
                                  title={
                                    cleanSnippet
                                      ? `${citation.document_title ? citation.document_title + ' — ' : ''}${pageLabel}: "${cleanSnippet}"\nClick to view in document`
                                      : `Click to view ${pageLabel} in document`
                                  }
                                >
                                  <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 flex-shrink-0">
                                    {showDocTitle ? `${citation.document_title.slice(0, 14)}… · ${pageLabel}` : pageLabel}
                                  </span>
                                  {cleanSnippet && (
                                    <span className="text-[11px] text-zinc-400 truncate max-w-[140px] sm:max-w-[190px] group-hover/pill:text-zinc-200">
                                      {cleanSnippet}
                                    </span>
                                  )}
                                  <ExternalLink className="w-3 h-3 text-emerald-500/70 group-hover/pill:text-emerald-300 flex-shrink-0 ml-auto" />
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => handleCopyMessage(msg.content, idx)}
                        className="opacity-70 lg:opacity-0 lg:group-hover:opacity-100 absolute top-2 right-2 p-1 text-zinc-400 hover:text-indigo-400 bg-zinc-950/80 rounded-md border border-zinc-800 transition-opacity"
                        title={copiedIdx === idx ? 'Copied!' : 'Copy message'}
                        aria-label="Copy message"
                      >
                        {copiedIdx === idx ? (
                          <Check className="w-3 h-3 text-emerald-400" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}

        {sending && (
          <div className="flex gap-3 text-xs">
            <div className="w-7 h-7 rounded-lg bg-indigo-600/20 text-indigo-400 border border-indigo-500/30 flex items-center justify-center flex-shrink-0">
              <Bot className="w-3.5 h-3.5" />
            </div>
            <div className="bg-zinc-900 border border-zinc-800 text-zinc-400 rounded-2xl px-4 py-3 flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-400" />
              <span>DocMind is thinking...</span>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Input Bar */}
      <div className="p-3 sm:p-4 border-t border-zinc-800/80 bg-zinc-950 flex-shrink-0">
        <form onSubmit={handleSubmit} className="relative flex items-center">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={sending}
            placeholder={
              !activeSession
                ? 'Ask across your documents or start a new chat...'
                : 'Ask anything about your document...'
            }
            className="w-full bg-zinc-900/90 border border-zinc-800 rounded-xl py-3 pl-4 pr-11 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-indigo-500/80 transition-all disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={!input.trim() || sending}
            className="absolute right-2.5 p-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg transition-all disabled:opacity-40 disabled:hover:bg-indigo-600 shadow-sm"
            aria-label="Send message"
          >
            {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
          </button>
        </form>
      </div>
    </div>
  );
}
