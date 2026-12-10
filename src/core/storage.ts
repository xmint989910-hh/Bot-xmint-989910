import { HARD_LLM_CALL_BUDGET, IDB_NAME, STORAGE_PREFIX } from '../config/models';
import { DEFAULT_REPUTATION } from './logic';
import type {
  AgentReputationMap,
  AppSettings,
  ChatMessage,
  FeedbackEntry,
  KnowledgeNote,
  PromptSuggestion,
  TaskPlan,
  UserGoal,
} from './types';

const DB_VERSION = 1;
const STORES = {
  messages: 'messages',
  notes: 'notes',
  goals: 'goals',
  plans: 'plans',
  feedback: 'feedback',
  suggestions: 'suggestions',
  meta: 'meta',
} as const;

type StoreName = (typeof STORES)[keyof typeof STORES];

const SETTINGS_KEY = `${STORAGE_PREFIX}settings`;

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'auto',
  maxLlmCalls: HARD_LLM_CALL_BUDGET,
  enableAmbiguityClassifier: true,
  userCoords: null,
  activePromptAddons: [],
};

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const theme =
      parsed.theme === 'light' ||
      parsed.theme === 'dark' ||
      parsed.theme === 'amoled' ||
      parsed.theme === 'auto'
        ? parsed.theme
        : 'auto';
    return {
      theme,
      maxLlmCalls: Math.max(1, Math.min(HARD_LLM_CALL_BUDGET, Number(parsed.maxLlmCalls) || HARD_LLM_CALL_BUDGET)),
      enableAmbiguityClassifier: parsed.enableAmbiguityClassifier !== false,
      userCoords:
        parsed.userCoords &&
        typeof parsed.userCoords.lat === 'number' &&
        typeof parsed.userCoords.lon === 'number'
          ? parsed.userCoords
          : null,
      activePromptAddons: Array.isArray(parsed.activePromptAddons)
        ? parsed.activePromptAddons.filter((x): x is string => typeof x === 'string').slice(0, 12)
        : [],
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota issues
  }
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const store of Object.values(STORES)) {
        if (!db.objectStoreNames.contains(store)) {
          db.createObjectStore(store, { keyPath: 'id' });
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function getAll<T>(storeName: StoreName): Promise<T[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve((req.result as T[]) ?? []);
    req.onerror = () => reject(req.error);
  });
}

async function putItem<T extends { id: string }>(storeName: StoreName, item: T): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function deleteItem(storeName: StoreName, id: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function clearStore(storeName: StoreName): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export const storage = {
  async getMessages(): Promise<ChatMessage[]> {
    const list = await getAll<ChatMessage>(STORES.messages);
    return list.sort((a, b) => a.createdAt - b.createdAt);
  },
  putMessage: (msg: ChatMessage) => putItem(STORES.messages, msg),
  clearMessages: () => clearStore(STORES.messages),

  async getNotes(): Promise<KnowledgeNote[]> {
    const list = await getAll<KnowledgeNote>(STORES.notes);
    return list.sort((a, b) => b.updatedAt - a.updatedAt);
  },
  putNote: (note: KnowledgeNote) => putItem(STORES.notes, note),
  deleteNote: (id: string) => deleteItem(STORES.notes, id),

  async searchNotes(query: string): Promise<KnowledgeNote[]> {
    const all = await this.getNotes();
    const q = query.trim().toLowerCase();
    if (!q) return all;
    const terms = q.split(/\s+/).filter(Boolean);
    return all.filter((n) => {
      const hay = `${n.title} ${n.content} ${n.tags.join(' ')}`.toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
  },

  async getGoals(): Promise<UserGoal[]> {
    const list = await getAll<UserGoal>(STORES.goals);
    return list.sort((a, b) => b.updatedAt - a.updatedAt);
  },
  putGoal: (goal: UserGoal) => putItem(STORES.goals, goal),
  deleteGoal: (id: string) => deleteItem(STORES.goals, id),

  async getPlans(): Promise<TaskPlan[]> {
    const list = await getAll<TaskPlan>(STORES.plans);
    return list.sort((a, b) => b.createdAt - a.createdAt);
  },
  putPlan: (plan: TaskPlan) => putItem(STORES.plans, plan),
  deletePlan: (id: string) => deleteItem(STORES.plans, id),

  async getFeedback(): Promise<FeedbackEntry[]> {
    const list = await getAll<FeedbackEntry>(STORES.feedback);
    return list.sort((a, b) => b.createdAt - a.createdAt);
  },
  putFeedback: (entry: FeedbackEntry) => putItem(STORES.feedback, entry),

  async getSuggestions(): Promise<PromptSuggestion[]> {
    const list = await getAll<PromptSuggestion>(STORES.suggestions);
    return list.sort((a, b) => b.createdAt - a.createdAt);
  },
  putSuggestion: (item: PromptSuggestion) => putItem(STORES.suggestions, item),

  async getReputation(): Promise<AgentReputationMap> {
    const list = await getAll<{ id: string; data: AgentReputationMap }>(STORES.meta);
    const found = list.find((x) => x.id === 'reputation');
    return found ? { ...DEFAULT_REPUTATION, ...found.data } : { ...DEFAULT_REPUTATION };
  },
  async saveReputation(rep: AgentReputationMap): Promise<void> {
    await putItem(STORES.meta, { id: 'reputation', data: rep });
  },

  async exportAllJson(): Promise<string> {
    const [messages, notes, goals, plans, feedback, suggestions, reputation] = await Promise.all([
      this.getMessages(),
      this.getNotes(),
      this.getGoals(),
      this.getPlans(),
      this.getFeedback(),
      this.getSuggestions(),
      this.getReputation(),
    ]);
    return JSON.stringify(
      {
        app: 'xmint-989910',
        exportedAt: new Date().toISOString(),
        settings: loadSettings(),
        reputation,
        messages,
        notes,
        goals,
        plans,
        feedback,
        promptSuggestions: suggestions,
      },
      null,
      2
    );
  },

  async forgetEverything(): Promise<void> {
    await Promise.all(Object.values(STORES).map((s) => clearStore(s)));
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(STORAGE_PREFIX)) keysToRemove.push(k);
      }
      for (const k of keysToRemove) localStorage.removeItem(k);
    } catch {
      // Ignore
    }
  },
};
