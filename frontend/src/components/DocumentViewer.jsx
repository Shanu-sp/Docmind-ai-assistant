import React, { useState, useEffect, useRef } from 'react';
import { FileText, Sparkles, HelpCircle, Eye, AlignLeft, HardDrive, RotateCw, Loader2, Send, AlertCircle } from 'lucide-react';
import { fetchDocumentFileBlob } from '../services/api';

export default function DocumentViewer({
  document: doc,
  citationTarget = null,
  onClearTargetPage,
  onPromptChipClick,
  onReanalyzeDocument
}) {
  const [activeTab, setActiveTab] = useState('summary'); // 'summary' | 'text' | 'preview'
  const [focusInput, setFocusInput] = useState('');
  const [showFocusInput, setShowFocusInput] = useState(false);
  const [reanalyzing, setReanalyzing] = useState(false);
  const [reanalyzeError, setReanalyzeError] = useState('');
  const [pdfUnavailable, setPdfUnavailable] = useState(false);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfBlobUrl, setPdfBlobUrl] = useState('');
  const highlightRef = useRef(null);

  const targetPage = citationTarget?.page || null;
  const targetSnippet = citationTarget?.snippet || null;
  const docId = doc?.id;
  const docFileType = doc?.file_type;

  // Reset transient UI state cleanly when switching documents
  useEffect(() => {
    setReanalyzeError('');
    setShowFocusInput(false);
    setFocusInput('');
    setActiveTab('summary');
  }, [docId]);

  // Sync tab and viewer position whenever a citation pill is clicked (including re-clicks on the same page)
  useEffect(() => {
    if (citationTarget) {
      if (docFileType === 'pdf' && !pdfUnavailable) {
        setActiveTab('preview');
      } else {
        setActiveTab('text');
      }
    }
  }, [citationTarget, docFileType, pdfUnavailable]);

  // Fetch authenticated PDF via JWT-protected endpoint so preview works when DEBUG=False & isolates tenants
  useEffect(() => {
    let cancelled = false;
    let objectUrl = '';
    setPdfUnavailable(false);
    setPdfBlobUrl('');

    if (!docId || docFileType !== 'pdf') {
      setPdfLoading(false);
      return;
    }

    setPdfLoading(true);
    fetchDocumentFileBlob(docId)
      .then((blobData) => {
        if (cancelled) return;
        const pdfBlob = new Blob([blobData], { type: 'application/pdf' });
        objectUrl = URL.createObjectURL(pdfBlob);
        setPdfBlobUrl(objectUrl);
      })
      .catch(() => {
        if (!cancelled) {
          setPdfUnavailable(true);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setPdfLoading(false);
        }
      });

    return () => {
      cancelled = true;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [docId, docFileType]);

  // Smoothly scroll to highlighted citation snippet inside Extracted Text view
  useEffect(() => {
    if (activeTab === 'text' && targetSnippet && highlightRef.current) {
      highlightRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeTab, targetSnippet, citationTarget?.ts]);

  if (!doc) {
    return (
      <div className="flex-1 bg-zinc-950 flex flex-col items-center justify-center p-8 text-center border-r border-zinc-800/80">
        <div className="w-16 h-16 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center mb-4 text-zinc-500 shadow-inner">
          <FileText className="w-8 h-8 text-indigo-400/80" />
        </div>
        <h3 className="text-lg font-semibold text-zinc-200 mb-1">No Document Selected</h3>
        <p className="text-xs text-zinc-500 max-w-sm">
          Select an uploaded document from the sidebar or upload a new file to analyze text, view summaries, and chat with AI.
        </p>
      </div>
    );
  }

  const formatFileSize = (bytes) => {
    if (!bytes) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  };

  const handleReanalyzeSubmit = async (e) => {
    e?.preventDefault();
    if (reanalyzing || !onReanalyzeDocument) return;
    setReanalyzing(true);
    setReanalyzeError('');
    try {
      await onReanalyzeDocument(doc.id, focusInput.trim() || null);
      setShowFocusInput(false);
      setFocusInput('');
    } catch (err) {
      console.error(err);
      setReanalyzeError(
        err.response?.data?.error || 'Failed to regenerate AI summary. Please try again in a moment.'
      );
    } finally {
      setReanalyzing(false);
    }
  };

  // Renders extracted text with highlighted citation match when a snippet is targeted
  const renderHighlightedText = (fullText, snippet) => {
    if (!fullText) return 'No text extracted.';
    if (!snippet) return fullText;

    const cleanSearch = snippet.replace(/\.\.\.$/, '').trim().slice(0, 60);
    if (cleanSearch.length < 10) return fullText;

    const lowerFull = fullText.toLowerCase();
    let idx = lowerFull.indexOf(cleanSearch.toLowerCase());
    let matchLen = cleanSearch.length;

    if (idx === -1) {
      const shorter = cleanSearch.slice(0, 32);
      idx = lowerFull.indexOf(shorter.toLowerCase());
      matchLen = shorter.length;
    }

    if (idx === -1) return fullText;

    const matchEnd = Math.min(fullText.length, idx + Math.max(matchLen, Math.min(snippet.length, 160)));
    return (
      <>
        {fullText.slice(0, idx)}
        <mark
          ref={highlightRef}
          className="bg-emerald-500/25 text-emerald-200 px-1 py-0.5 rounded border border-emerald-500/40"
        >
          {fullText.slice(idx, matchEnd)}
        </mark>
        {fullText.slice(matchEnd)}
      </>
    );
  };

  return (
    <div className="flex-1 bg-zinc-950 flex flex-col h-full lg:h-screen lg:border-r border-zinc-800/80 overflow-hidden">
      {/* Header Bar */}
      <div className="min-h-16 py-3 px-4 sm:px-6 border-b border-zinc-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-zinc-900/40 backdrop-blur-md flex-shrink-0">
        <div className="flex items-center gap-3 min-w-0 pr-2">
          <div className="p-2 rounded-lg bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 flex-shrink-0">
            <FileText className="w-5 h-5 flex-shrink-0" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-zinc-100 truncate">{doc.title}</h2>
            <div className="flex items-center gap-2 text-[11px] text-zinc-400 mt-0.5">
              <span className="uppercase font-semibold text-indigo-400 px-1.5 py-0.2 bg-indigo-500/10 rounded">
                {doc.file_type}
              </span>
              <span>•</span>
              <span className="flex items-center gap-1">
                <HardDrive className="w-3 h-3 text-zinc-400" />
                {formatFileSize(doc.file_size)}
              </span>
            </div>
          </div>
        </div>

        {/* View Tabs & Action */}
        <div className="flex items-center gap-2 overflow-x-auto max-w-full pb-0.5 sm:pb-0 flex-shrink-0">
          <div className="flex bg-zinc-900 p-1 rounded-xl border border-zinc-800 text-xs font-medium">
            <button
              onClick={() => setActiveTab('summary')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all whitespace-nowrap ${
                activeTab === 'summary'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>AI Insights</span>
            </button>
            <button
              onClick={() => setActiveTab('text')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all whitespace-nowrap ${
                activeTab === 'text'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <AlignLeft className="w-3.5 h-3.5" />
              <span>Extracted Text</span>
            </button>
            {doc.file_type === 'pdf' && (
              <button
                onClick={() => setActiveTab('preview')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all whitespace-nowrap ${
                  activeTab === 'preview'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>PDF Preview</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Content Body */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
        {activeTab === 'summary' && (
          <div className="space-y-6 max-w-3xl">
            {/* Executive Summary Card */}
            <div className="p-5 bg-gradient-to-b from-zinc-900/90 to-zinc-900/40 border border-zinc-800 rounded-2xl shadow-lg">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-indigo-400">
                  <Sparkles className="w-4 h-4 text-indigo-400" />
                  <span>Executive Summary</span>
                </div>

                <button
                  onClick={() => setShowFocusInput(!showFocusInput)}
                  className="flex items-center gap-1.5 text-xs text-zinc-400 hover:text-indigo-300 bg-zinc-800/80 px-2.5 py-1 rounded-lg border border-zinc-700/60 transition-colors"
                >
                  <RotateCw className="w-3 h-3" />
                  <span>Custom Summary Focus</span>
                </button>
              </div>

              {showFocusInput && (
                <form onSubmit={handleReanalyzeSubmit} className="mb-4 flex gap-2">
                  <input
                    type="text"
                    value={focusInput}
                    onChange={(e) => setFocusInput(e.target.value)}
                    placeholder="E.g., financial metrics, risks, key dates..."
                    className="flex-1 bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-indigo-500"
                  />
                  <button
                    type="submit"
                    disabled={reanalyzing}
                    className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-medium transition-colors flex items-center gap-1"
                  >
                    {reanalyzing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />}
                    <span>Generate</span>
                  </button>
                </form>
              )}

              {reanalyzeError && (
                <div className="mb-4 p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl flex items-center gap-2 text-rose-300 text-xs">
                  <AlertCircle className="w-4 h-4 flex-shrink-0" />
                  <span>{reanalyzeError}</span>
                </div>
              )}

              {reanalyzing ? (
                <div className="py-8 flex flex-col items-center justify-center space-y-2 text-zinc-400">
                  <Loader2 className="w-6 h-6 animate-spin text-indigo-400" />
                  <p className="text-xs">Regenerating summary insights with Gemini AI...</p>
                </div>
              ) : doc.executive_summary && doc.executive_summary.length > 0 ? (
                <ul className="space-y-3">
                  {doc.executive_summary.map((point, index) => (
                    <li key={index} className="flex items-start gap-3 text-sm text-zinc-300 leading-relaxed">
                      <span className="flex-shrink-0 w-5 h-5 rounded-full bg-indigo-500/10 text-indigo-400 text-xs font-semibold flex items-center justify-center border border-indigo-500/20 mt-0.5">
                        {index + 1}
                      </span>
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-zinc-500 italic">No summary generated for this document yet.</p>
              )}
            </div>

            {/* Dynamic Suggested Action Chips */}
            {doc.suggested_questions && doc.suggested_questions.length > 0 && (
              <div className="p-5 bg-zinc-900/50 border border-zinc-800 rounded-2xl">
                <div className="flex items-center gap-2 mb-3 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  <HelpCircle className="w-4 h-4 text-indigo-400" />
                  <span>Suggested Prompts to Ask</span>
                </div>

                <div className="flex flex-wrap gap-2">
                  {doc.suggested_questions.map((q, idx) => (
                    <button
                      key={idx}
                      onClick={() => onPromptChipClick && onPromptChipClick(q)}
                      className="px-3.5 py-2 text-xs text-left bg-zinc-800/80 hover:bg-indigo-600/20 hover:text-indigo-300 hover:border-indigo-500/40 border border-zinc-700/60 rounded-xl text-zinc-300 transition-all active:scale-[0.98] shadow-sm flex items-center gap-2"
                    >
                      <Sparkles className="w-3 h-3 text-indigo-400 flex-shrink-0" />
                      <span>{q}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'text' && (
          <div className="p-5 bg-zinc-900/60 border border-zinc-800 rounded-2xl max-w-3xl">
            {(targetPage || targetSnippet) && (
              <div className="bg-emerald-950/80 border border-emerald-800/80 rounded-xl px-4 py-2.5 mb-4 flex items-center justify-between text-xs text-emerald-300 shadow-sm">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  <span>
                    {targetPage
                      ? <>Viewing <strong>Page {targetPage}</strong> excerpt referenced by AI citation</>
                      : 'Highlighting referenced excerpt from AI citation'}
                  </span>
                </div>
                {onClearTargetPage && (
                  <button
                    onClick={onClearTargetPage}
                    className="text-[11px] text-emerald-400 hover:text-emerald-200 underline cursor-pointer"
                  >
                    Dismiss
                  </button>
                )}
              </div>
            )}
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-3">Extracted Plain Text</h3>
            <pre className="text-xs text-zinc-300 leading-relaxed whitespace-pre-wrap font-mono bg-zinc-950/60 p-4 rounded-xl border border-zinc-800 max-h-[600px] overflow-y-auto">
              {renderHighlightedText(doc.extracted_text, targetSnippet)}
            </pre>
          </div>
        )}

        {activeTab === 'preview' && doc.file_type === 'pdf' && (
          pdfUnavailable ? (
            <div className="p-5 bg-zinc-900/60 border border-zinc-800 rounded-2xl max-w-3xl space-y-4">
              <div className="bg-amber-950/60 border border-amber-800/60 rounded-xl px-4 py-3 flex items-center gap-2.5 text-xs text-amber-300">
                <AlertCircle className="w-4 h-4 flex-shrink-0 text-amber-400" />
                <span>
                  Original PDF preview file is unavailable after server restart; displaying preserved extracted text below.
                </span>
              </div>
              <pre className="text-xs text-zinc-300 leading-relaxed whitespace-pre-wrap font-mono bg-zinc-950/60 p-4 rounded-xl border border-zinc-800 max-h-[560px] overflow-y-auto">
                {renderHighlightedText(doc.extracted_text, targetSnippet)}
              </pre>
            </div>
          ) : (
            <div className="w-full h-[650px] bg-zinc-900 rounded-2xl overflow-hidden border border-zinc-800 flex flex-col">
              {targetPage && (
                <div className="bg-emerald-950/80 border-b border-emerald-800/80 px-4 py-2.5 flex items-center justify-between text-xs text-emerald-300 flex-shrink-0 shadow-sm">
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                    <span>
                      Navigated to <strong>Page {targetPage}</strong> referenced in AI response
                    </span>
                  </div>
                  {onClearTargetPage && (
                    <button
                      onClick={onClearTargetPage}
                      className="text-[11px] text-emerald-400 hover:text-emerald-200 underline cursor-pointer"
                    >
                      Dismiss
                    </button>
                  )}
                </div>
              )}
              {pdfLoading ? (
                <div className="flex-1 flex flex-col items-center justify-center gap-2 text-zinc-400 text-xs">
                  <Loader2 className="w-6 h-6 animate-spin text-indigo-400" />
                  <span>Loading secure PDF preview...</span>
                </div>
              ) : pdfBlobUrl ? (
                <iframe
                  key={`${docId}-${pdfBlobUrl}-page-${targetPage || 'root'}`}
                  src={targetPage ? `${pdfBlobUrl}#page=${targetPage}` : pdfBlobUrl}
                  title="PDF Preview"
                  className="w-full flex-1 border-none"
                />
              ) : null}
            </div>
          )
        )}
      </div>
    </div>
  );
}
