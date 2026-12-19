import { useSyncExternalStore } from "react";
import type { CotEvent } from "../cot.ts";
import { loadSavedChat, saveChatMessage } from "../picture-cache.ts";
import { addTakReceiver, sendCot } from "../session.ts";
import {
  ALL_CHAT_ROOMS,
  type ChatKind,
  type ChatMessage,
  type ChatStatus,
  laterStatus,
  newReceiptEvent,
  parseChat,
  parseReceipt,
  wantsReceipt,
} from "./chat.ts";

/**
 * Chat seen in this tab, oldest first: what arrived and what we sent. TAK
 * Server doesn't archive chat, so it's also kept in this browser
 * (`picture-cache.ts`) for a reload to come back to.
 */
let messages: ChatMessage[] = [];
// Anyone on TAK can send chat; keep what a long shift needs, not everything.
const MAX_MESSAGES = 1000;
const MAX_TEXT = 4000;
const listeners = new Set<() => void>();
// A conversation shown twice in a row reads each message once.
const readSent = new Set<string>();

const add = (added: ChatMessage[]) => {
  const known = new Set(messages.map((m) => m.id));
  const fresh = added.filter((m) => !known.has(m.id));
  if (fresh.length === 0) return;
  messages = [...messages, ...fresh].sort((a, b) => a.time - b.time).slice(-MAX_MESSAGES);
  for (const listener of listeners) listener();
};

const save = (message: ChatMessage) =>
  void saveChatMessage(message).catch((err) => console.warn("Saving a chat message failed", err));

/** A receipt for one of ours moves its status on; kept with the message for a reload. */
const receiveReceipt = (messageId: string, status: ChatStatus) => {
  const message = messages.find((m) => m.id === messageId);
  if (!message || message.status === laterStatus(message.status, status)) return;
  const updated = { ...message, status: laterStatus(message.status, status) };
  messages = messages.map((m) => (m === message ? updated : m));
  for (const listener of listeners) listener();
  save(updated);
};

/** Tells the senders of direct messages to us that they're read, as ATAK does once they're shown. */
export const sendReadReceipts = (read: ChatMessage[], selfUid: string) => {
  for (const m of read) {
    if (!wantsReceipt(m, selfUid) || readSent.has(m.id)) continue;
    if (sendCot(newReceiptEvent(m, "read"), { local: false })) readSent.add(m.id);
  }
};

/** Files a `b-t-f` event or a receipt; false for anything that isn't chat. */
export const receiveChat = (event: CotEvent): boolean => {
  const receipt = parseReceipt(event);
  if (receipt) {
    receiveReceipt(receipt.messageId, receipt.status);
    return true;
  }
  const message = parseChat(event);
  if (!message) return false;
  if (messages.some((m) => m.id === message.id)) return true;
  const kept = { ...message, text: message.text.slice(0, MAX_TEXT) };
  add([kept]);
  save(kept);
  return true;
};

/** ATAK acknowledges a direct message as it arrives; history replayed later isn't news to anyone. */
const acknowledge = (event: CotEvent): boolean => {
  const message = parseChat(event);
  if (message && wantsReceipt(message, message.roomId)) {
    sendCot(newReceiptEvent(message, "delivered"), { local: false });
  }
  return false;
};

/** Puts back the chat kept in this browser, alongside anything that arrived meanwhile. */
export const restoreChat = async () => {
  const saved = await loadSavedChat().catch(() => []);
  // Saved before chat had team and group rooms: everything was All Chat Rooms or direct.
  const kindOf = (m: ChatMessage): ChatKind => (m.roomId === ALL_CHAT_ROOMS ? "all" : "direct");
  add(saved.map((m) => ({ ...m, kind: m.kind ?? kindOf(m) })));
};

export const useChatMessages = (): ChatMessage[] =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => messages,
  );

addTakReceiver({ any: receiveChat, live: acknowledge, restore: () => void restoreChat() });
