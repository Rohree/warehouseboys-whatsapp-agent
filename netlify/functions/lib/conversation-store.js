const { getStore, connectLambda } = require('@netlify/blobs');

// Conversation state lives in Netlify Blobs, one JSON document per customer phone number.
// Only DRY_RUN (tests/simulator) uses an in-memory map. In production a Blobs failure throws,
// so it shows up in the logs instead of silently losing state between invocations.
const memory = new Map();
let blobsAvailable = process.env.DRY_RUN !== '1';

// Lambda-style handlers (exports.handler) must call this once per invocation before using Blobs.
function connect(event) {
  if (!blobsAvailable || !event?.blobs) return;
  connectLambda(event);
  uncachedEdgeURL = JSON.parse(Buffer.from(event.blobs, 'base64').toString('utf8')).url_uncached;
  if (!uncachedEdgeURL) console.error('blobs: no uncached URL, reads may be up to 60s stale');
}

// Strong consistency is essential: default reads can be up to 60s old, which loses messages and
// overwrites replies. connectLambda() doesn't pass the uncached URL on, so we do.
let uncachedEdgeURL;
function store(name) {
  return getStore(uncachedEdgeURL ? { name, consistency: 'strong', uncachedEdgeURL } : name);
}

function mem(name) {
  if (!memory.has(name)) memory.set(name, new Map());
  return memory.get(name);
}

async function getJSON(name, key) {
  if (blobsAvailable) {
    try {
      return await store(name).get(key, { type: 'json' });
    } catch (err) {
      if (process.env.DRY_RUN !== '1') throw err;
      blobsAvailable = false;
    }
  }
  return mem(name).get(key) ?? null;
}

async function setJSON(name, key, value) {
  if (blobsAvailable) {
    try {
      await store(name).setJSON(key, value);
      return;
    } catch (err) {
      if (process.env.DRY_RUN !== '1') throw err;
      blobsAvailable = false;
    }
  }
  mem(name).set(key, JSON.parse(JSON.stringify(value)));
}

async function remove(name, key) {
  if (blobsAvailable) {
    try {
      await store(name).delete(key);
      return;
    } catch (err) {
      if (process.env.DRY_RUN !== '1') throw err;
      blobsAvailable = false;
    }
  }
  mem(name).delete(key);
}

async function listKeys(name) {
  if (blobsAvailable) {
    try {
      const { blobs } = await store(name).list();
      return blobs.map((b) => b.key);
    } catch (err) {
      if (process.env.DRY_RUN !== '1') throw err;
      blobsAvailable = false;
    }
  }
  return [...mem(name).keys()];
}

async function setBinary(name, key, buffer) {
  if (blobsAvailable) {
    try {
      await store(name).set(key, buffer);
      return;
    } catch (err) {
      if (process.env.DRY_RUN !== '1') throw err;
      blobsAvailable = false;
    }
  }
  mem(name).set(key, buffer);
}

async function getBinary(name, key) {
  if (blobsAvailable) {
    try {
      const data = await store(name).get(key, { type: 'arrayBuffer' });
      return data ? Buffer.from(data) : null;
    } catch (err) {
      if (process.env.DRY_RUN !== '1') throw err;
      blobsAvailable = false;
    }
  }
  return mem(name).get(key) ?? null;
}

const CONVERSATIONS = 'wa-conversations';
const MEDIA = 'wa-media';

function newConversation(phone) {
  return {
    phone,
    createdAt: new Date().toISOString(),
    profileName: null,
    mode: 'agent', // 'agent' | 'human'
    humanSince: null,
    handover: null, // { reason, summary, at }
    inboundSeq: 0,
    pending: [], // customer messages not yet answered by the agent
    seenMessageIds: [],
    transcript: [], // [{ role: 'customer'|'agent'|'team', text, at }]
    fields: {}, // everything the agent has captured
    lastStep: null,
    completedAt: null,
    referral: null,
    media: [], // [{ id, kind, mimeType, filename, caption, uploaded }]
    lastCustomerAt: null,
    reminderSentAt: null,
    clickup: { taskId: null, tags: [], dirty: false, lastError: null },
  };
}

async function getConversation(phone) {
  return getJSON(CONVERSATIONS, phone);
}

async function saveConversation(conv) {
  conv.updatedAt = new Date().toISOString();
  await setJSON(CONVERSATIONS, conv.phone, conv);
}

async function deleteConversation(phone) {
  await remove(CONVERSATIONS, phone);
}

async function listConversationPhones() {
  return listKeys(CONVERSATIONS);
}

module.exports = {
  connect,
  newConversation,
  getConversation,
  saveConversation,
  deleteConversation,
  listConversationPhones,
  saveMedia: (key, buf) => setBinary(MEDIA, key, buf),
  loadMedia: (key) => getBinary(MEDIA, key),
};
