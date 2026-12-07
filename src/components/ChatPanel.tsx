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
  getRoleLabel,
  type UserProfile,
} from '../types';
import { PropertyImage } from './PropertyImage';

interface ChatPanelProps {
  thread: ChatThread | null;
  currentUser: UserProfile | null;
  currentEmail: string;
  openSignal?: number;
  syncing?: boolean;
  onClose: () => void;
  onThreadDeleted?: (chatId: string) => void;
}

export function ChatPanel({
  thread,
  currentUser,
  currentEmail,
  openSignal = 0,
  syncing = false,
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
  const [sendError, setSendError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setConfirmDeleteThread(false);
    setSendError(null);
    setMinimized(false);
  }, [thread?.id, openSignal]);

  useEffect(() => {
    if (!thread || !currentUser || syncing) return;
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
  }, [thread?.id, currentUser?.uid, syncing]);

  useEffect(() => {
    if (!minimized) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, minimized]);

  if (!thread || !currentUser) return null;

  const isAdmin = currentUser.role === 'admin';
  const ownerDisplayName = thread.agentName || 'Pemilik Properti';

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || sending || syncing) return;
    setSendError(null);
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
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Gagal mengirim pesan.');
    } finally {
      setSending(false);
    }
  };

  const handleHardDeleteThread = async () => {
    if (!isAdmin || deletingThread || syncing) return;
    setSendError(null);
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
      setSendError(err instanceof Error ? err.message : 'Gagal melakukan Hard Delete chat.');
    } finally {
      setDeletingThread(false);
    }
  };

  const handleHardDeleteMessage = async (msg: ChatMessage) => {
    if (!isAdmin || deletingMessageId || syncing) return;
    setSendError(null);
    setDeletingMessageId(msg.id);
    try {
      await hardDeleteChatMessageAdmin({
        thread,
        message: msg,
        actor: currentUser,
        actorEmail: currentEmail,
      });
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Gagal menghapus pesan.');
    } finally {
      setDeletingMessageId(null);
    }
  };

  return (
    <aside
      className={`fixed bottom-2.5 right-2.5 sm:bottom-4 sm:right-4 z-[70] bg-white border border-slate-200 rounded-2xl shadow-2xl flex flex-col overflow-hidden transition-all duration-200 ${
        minimized
          ? 'w-[min(224px,calc(100vw-1.25rem))] sm:w-[290px]'
          : 'w-[min(276px,calc(100vw-1.25rem))] sm:w-[370px] max-h-[min(44vh,310px)] sm:max-h-[min(70vh,520px)]'
      }`}
      aria-label="Panel Chat Pemilik Properti"
    >
      {/* Header */}
      <div className="px-2.5 py-2 sm:px-3.5 sm:py-2.5 bg-[#0A1628] text-white flex items-center justify-between gap-1.5">
        <button
          type="button"
          onClick={() => setMinimized((m) => !m)}
          aria-expanded={!minimized}
          aria-label={minimized ? 'Perluas panel chat' : 'Perkecil panel chat'}
          className="flex items-center gap-2 min-w-0 flex-1 text-left"
        >
          <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg overflow-hidden bg-blue-800 shrink-0">
            <PropertyImage
              src={thread.propertyImage || ''}
              alt={thread.propertyTitle}
              className="w-full h-full object-cover"
            />
          </div>
          <div className="min-w-0">
            <div className="text-[10px] sm:text-[11px] text-[#D9B978] truncate">
              {minimized ? `Chat (${messages.length})` : `Pemilik: ${ownerDisplayName}`}
            </div>
            <h3 className="text-[11px] sm:text-xs font-semibold truncate">{thread.propertyTitle}</h3>
          </div>
        </button>
        <div className="flex items-center gap-0.5 shrink-0">
          {isAdmin && !minimized && !syncing && (
            <button
              type="button"
              onClick={() => setConfirmDeleteThread((v) => !v)}
              title="Hard Delete Panel Chat (Khusus Administrator)"
              aria-label="Hard Delete Panel Chat"
              className="inline-flex items-center gap-1 px-1.5 py-1 rounded-md bg-red-600/90 hover:bg-red-700 text-white text-[10px] font-semibold transition-colors"
            >
              <Trash2 className="w-3 h-3" />
              <span className="hidden sm:inline">Hapus</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setMinimized((m) => !m)}
            aria-label={minimized ? 'Perluas panel chat' : 'Minimize panel chat'}
            title={minimized ? 'Perluas chat' : 'Minimize chat'}
            className="w-7 h-7 rounded-md hover:bg-blue-800 flex items-center justify-center text-blue-100 shrink-0"
          >
            {minimized ? <ChevronUp className="w-3.5 h-3.5" /> : <Minus className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup panel chat"
            title="Tutup panel chat"
            className="w-7 h-7 rounded-md hover:bg-blue-800 flex items-center justify-center text-blue-100 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {!minimized && (
        <>
          {/* Admin-only Inline Hard Delete Confirmation */}
          {isAdmin && confirmDeleteThread && (
            <div className="px-2.5 py-2 sm:px-3.5 sm:py-2.5 bg-red-50 border-b border-red-200 space-y-1.5">
              <p className="text-[11px] text-red-900 leading-relaxed">
                <strong>Hard Delete Permanen:</strong> Hapus panel chat ini beserta seluruh riwayat pesan dari Firebase?
              </p>
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  disabled={deletingThread}
                  onClick={() => setConfirmDeleteThread(false)}
                  className="px-2 py-1 text-[11px] font-semibold text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={deletingThread}
                  onClick={() => void handleHardDeleteThread()}
                  className="px-2 py-1 text-[11px] font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-60 rounded-md"
                >
                  {deletingThread ? 'Menghapus...' : 'Hapus Permanen'}
                </button>
              </div>
            </div>
          )}

          {sendError && (
            <div className="px-2.5 py-1.5 sm:px-3.5 bg-red-50 border-b border-red-200 text-[11px] text-red-700">
              {sendError}
            </div>
          )}

          {/* Messages Feed */}
          <div className="flex-1 overflow-y-auto p-2.5 sm:p-3.5 space-y-2 bg-slate-50 min-h-[96px] sm:min-h-[190px]">
            {syncing ? (
              <div className="text-center py-4 px-2">
                <p className="text-[11px] text-slate-500">Menghubungkan chat real-time dengan Pemilik Properti...</p>
              </div>
            ) : messages.length === 0 ? (
              <div className="text-center py-3 sm:py-6 px-2">
                <MessageSquare className="w-6 h-6 text-blue-600/50 mx-auto mb-1.5" />
                <p className="text-[11px] sm:text-xs text-slate-600">
                  Chat langsung dengan Pemilik Properti secara real-time tanpa persetujuan Admin.
                </p>
              </div>
            ) : (
              messages.map((msg) => {
                const mine = msg.senderId === currentUser.uid;
                return (
                  <div key={msg.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                    <div className="text-[10px] text-slate-500 mb-0.5 flex items-center gap-1">
                      <span className="font-medium text-slate-700">{msg.senderName}</span>
                      <span>·</span>
                      <span>{getRoleLabel(msg.senderRole)}</span>
                    </div>
                    <div
                      className={`max-w-[86%] rounded-xl px-2.5 py-1.5 sm:px-3 sm:py-2 text-xs leading-relaxed ${
                        mine
                          ? 'bg-[#0A1628] text-white rounded-br-sm'
                          : 'bg-white border border-slate-200 text-slate-800 rounded-bl-sm'
                      }`}
                    >
                      {msg.text}
                    </div>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <span className="text-[9px] text-slate-400 tabular-nums">
                        {formatTimestamp(msg.createdAt)}
                      </span>
                      {isAdmin && (
                        <button
                          type="button"
                          disabled={deletingMessageId === msg.id}
                          onClick={() => void handleHardDeleteMessage(msg)}
                          title="Hard Delete pesan ini (Admin)"
                          className="inline-flex items-center gap-0.5 text-[9px] font-medium text-red-600 hover:text-red-800 disabled:opacity-50"
                        >
                          <Trash2 className="w-2.5 h-2.5" />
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
          <form onSubmit={handleSend} className="p-2 sm:p-2.5 border-t border-slate-200 bg-white flex items-center gap-1.5">
            <input
              type="text"
              value={draft}
              disabled={syncing}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={FIELD_LIMITS.CHAT_MESSAGE_MAX}
              placeholder={syncing ? 'Menyiapkan panel chat...' : 'Tulis pesan ke Pemilik Properti...'}
              className="flex-1 min-w-0 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 disabled:bg-slate-50"
            />
            <button
              type="submit"
              disabled={!draft.trim() || sending || syncing}
              className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 sm:px-3 text-xs font-semibold text-white bg-[#0A1628] hover:bg-blue-900 disabled:opacity-50 rounded-lg transition-colors shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              <span className="sr-only sm:not-sr-only">Kirim</span>
            </button>
          </form>
        </>
      )}
    </aside>
  );
}
