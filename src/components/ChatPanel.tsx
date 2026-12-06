import { useEffect, useRef, useState } from 'react';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { ChevronUp, MessageSquare, Minus, Send, Trash2, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  hardDeleteChatMessageAdmin,
  hardDeleteChatThreadCascade,
  sendChatMessage,
} from '../lib/firestoreService';
import {
  type ChatMessage,
  type ChatThread,
  FIELD_LIMITS,
  formatTimestamp,
  ROLE_LABELS,
  type UserProfile,
} from '../types';
import { PropertyImage } from './PropertyImage';

interface ChatPanelProps {
  thread: ChatThread | null;
  currentUser: UserProfile | null;
  currentEmail: string;
  openSignal?: number;
  onClose: () => void;
  onThreadDeleted?: (chatId: string) => void;
}

export function ChatPanel({
  thread,
  currentUser,
  currentEmail,
  openSignal = 0,
  onClose,
  onThreadDeleted,
}: ChatPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [confirmDeleteThread, setConfirmDeleteThread] = useState(false);
  const [deletingThread, setDeletingThread] = useState(false);
  const [deletingMessageId, setDeletingMessageId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setConfirmDeleteThread(false);
    setDeleteError(null);
    setMinimized(false);
  }, [thread?.id, openSignal]);

  useEffect(() => {
    if (!thread || !currentUser) return;
    const path = `chats/${thread.id}/messages`;
    const q = query(collection(db, path), orderBy('createdAt', 'asc'), limit(100));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const items = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ChatMessage, 'id'>) }));
        setMessages(items);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    );
    return unsub;
  }, [thread?.id, currentUser?.uid]);

  useEffect(() => {
    if (!minimized) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, minimized]);

  if (!thread || !currentUser) return null;

  const isAdmin = currentUser.role === 'admin';

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || sending) return;
    setSending(true);
    try {
      await sendChatMessage({
        chatId: thread.id,
        thread,
        sender: currentUser,
        senderEmail: currentEmail,
        text: trimmed,
      });
      setDraft('');
    } finally {
      setSending(false);
    }
  };

  const handleHardDeleteThread = async () => {
    if (!isAdmin || deletingThread) return;
    setDeleteError(null);
    setDeletingThread(true);
    try {
      await hardDeleteChatThreadCascade({
        thread,
        actor: currentUser,
        actorEmail: currentEmail,
      });
      setConfirmDeleteThread(false);
      onThreadDeleted?.(thread.id);
      onClose();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Gagal melakukan Hard Delete chat.');
    } finally {
      setDeletingThread(false);
    }
  };

  const handleHardDeleteMessage = async (msg: ChatMessage) => {
    if (!isAdmin || deletingMessageId) return;
    setDeleteError(null);
    setDeletingMessageId(msg.id);
    try {
      await hardDeleteChatMessageAdmin({
        thread,
        message: msg,
        actor: currentUser,
        actorEmail: currentEmail,
      });
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Gagal menghapus pesan.');
    } finally {
      setDeletingMessageId(null);
    }
  };

  return (
    <aside
      className={`fixed bottom-3 right-3 sm:bottom-4 sm:right-4 z-50 bg-white border border-slate-200 rounded-2xl shadow-2xl flex flex-col overflow-hidden transition-all duration-200 ${
        minimized
          ? 'w-[min(272px,calc(100vw-1.5rem))] sm:w-[320px]'
          : 'w-[min(320px,calc(100vw-1.5rem))] sm:w-[390px] max-h-[54dvh] sm:max-h-[72vh]'
      }`}
      aria-label="Panel Chat Agen Properti"
    >
      {/* Header */}
      <div className="px-3 py-2.5 sm:px-4 sm:py-3 bg-[#0A1628] text-white flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setMinimized((m) => !m)}
          aria-expanded={!minimized}
          aria-label={minimized ? 'Perluas panel chat' : 'Perkecil panel chat'}
          className="flex items-center gap-2 min-w-0 flex-1 text-left"
        >
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg overflow-hidden bg-blue-800 shrink-0">
            <PropertyImage
              src={thread.propertyImage || ''}
              alt={thread.propertyTitle}
              className="w-full h-full object-cover"
            />
          </div>
          <div className="min-w-0">
            <div className="text-[11px] sm:text-xs text-blue-200 truncate">
              {minimized ? `Chat (${messages.length})` : `Kontak: ${thread.agentName}`}
            </div>
            <h3 className="text-xs sm:text-sm font-semibold truncate">{thread.propertyTitle}</h3>
          </div>
        </button>
        <div className="flex items-center gap-1 shrink-0">
          {isAdmin && !minimized && (
            <button
              type="button"
              onClick={() => setConfirmDeleteThread((v) => !v)}
              title="Hard Delete Panel Chat (Khusus Administrator)"
              aria-label="Hard Delete Panel Chat"
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-red-600/90 hover:bg-red-700 text-white text-[11px] font-semibold transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Hard Delete</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setMinimized((m) => !m)}
            aria-label={minimized ? 'Perluas panel chat' : 'Minimize panel chat'}
            title={minimized ? 'Perluas chat' : 'Minimize chat'}
            className="w-8 h-8 rounded-lg hover:bg-blue-800 flex items-center justify-center text-blue-100 shrink-0"
          >
            {minimized ? <ChevronUp className="w-4 h-4" /> : <Minus className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup panel chat"
            title="Tutup panel chat"
            className="w-8 h-8 rounded-lg hover:bg-blue-800 flex items-center justify-center text-blue-100 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {!minimized && (
        <>
          {/* Admin-only Inline Hard Delete Confirmation */}
          {isAdmin && confirmDeleteThread && (
            <div className="px-3 py-2.5 sm:px-4 sm:py-3 bg-red-50 border-b border-red-200 space-y-2">
              <p className="text-xs text-red-900 leading-relaxed">
                <strong>Hard Delete Permanen:</strong> Hapus panel chat ini beserta seluruh riwayat pesan dari Firebase? Tindakan ini tidak dapat dibatalkan.
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={deletingThread}
                  onClick={() => setConfirmDeleteThread(false)}
                  className="px-2.5 py-1 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={deletingThread}
                  onClick={() => void handleHardDeleteThread()}
                  className="px-2.5 py-1 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-60 rounded-md"
                >
                  {deletingThread ? 'Menghapus...' : 'Ya, Hapus Permanen'}
                </button>
              </div>
            </div>
          )}

          {deleteError && (
            <div className="px-3 py-2 sm:px-4 bg-red-50 border-b border-red-200 text-xs text-red-700">
              {deleteError}
            </div>
          )}

          {/* Messages Feed */}
          <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2.5 sm:space-y-3 bg-slate-50 min-h-[150px] sm:min-h-[240px]">
            {messages.length === 0 ? (
              <div className="text-center py-5 sm:py-8 px-3">
                <MessageSquare className="w-7 h-7 sm:w-8 sm:h-8 text-blue-600/50 mx-auto mb-2" />
                <p className="text-xs text-slate-600">
                  Tanyakan detail properti, jadwal survei, atau negosiasi harga langsung melalui panel chat ini.
                </p>
              </div>
            ) : (
              messages.map((msg) => {
                const mine = msg.senderId === currentUser.uid;
                return (
                  <div key={msg.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                    <div className="text-[10px] sm:text-[11px] text-slate-500 mb-0.5 flex items-center gap-1.5">
                      <span className="font-medium text-slate-700">{msg.senderName}</span>
                      <span>·</span>
                      <span>{ROLE_LABELS[msg.senderRole]}</span>
                    </div>
                    <div
                      className={`max-w-[85%] rounded-xl px-3 py-1.5 sm:px-3.5 sm:py-2 text-xs sm:text-sm leading-relaxed ${
                        mine
                          ? 'bg-[#0A1628] text-white rounded-br-sm'
                          : 'bg-white border border-slate-200 text-slate-800 rounded-bl-sm'
                      }`}
                    >
                      {msg.text}
                    </div>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="text-[10px] text-slate-400 tabular-nums">
                        {formatTimestamp(msg.createdAt)}
                      </span>
                      {isAdmin && (
                        <button
                          type="button"
                          disabled={deletingMessageId === msg.id}
                          onClick={() => void handleHardDeleteMessage(msg)}
                          title="Hard Delete pesan ini (Admin)"
                          className="inline-flex items-center gap-0.5 text-[10px] font-medium text-red-600 hover:text-red-800 disabled:opacity-50"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>{deletingMessageId === msg.id ? 'Menghapus...' : 'Hapus'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
            <div ref={bottomRef} />
          </div>

          {/* Composer */}
          <form onSubmit={handleSend} className="p-2.5 sm:p-3 border-t border-slate-200 bg-white flex items-center gap-2">
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={FIELD_LIMITS.CHAT_MESSAGE_MAX}
              placeholder="Tulis pesan..."
              className="flex-1 min-w-0 px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20"
            />
            <button
              type="submit"
              disabled={!draft.trim() || sending}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:px-3.5 text-xs sm:text-sm font-semibold text-white bg-[#0A1628] hover:bg-blue-900 disabled:opacity-50 rounded-lg transition-colors shrink-0"
            >
              <Send className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              <span className="sr-only sm:not-sr-only">Kirim</span>
            </button>
          </form>
        </>
      )}
    </aside>
  );
}
