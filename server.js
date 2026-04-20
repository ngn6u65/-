const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const session = require('express-session');
const cookieParser = require('cookie-parser');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
  pingTimeout: 60000,
  pingInterval: 25000
});

// Database setup
const db = new Database('messenger.db');
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    avatar_color TEXT DEFAULT '#6C63FF',
    status TEXT DEFAULT 'offline',
    last_seen INTEGER DEFAULT 0,
    created_at INTEGER DEFAULT (strftime('%s','now'))
  );

  CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY,
    type TEXT DEFAULT 'direct',
    name TEXT,
    created_at INTEGER DEFAULT (strftime('%s','now'))
  );

  CREATE TABLE IF NOT EXISTS conversation_members (
    conversation_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    joined_at INTEGER DEFAULT (strftime('%s','now')),
    PRIMARY KEY (conversation_id, user_id),
    FOREIGN KEY (conversation_id) REFERENCES conversations(id),
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL,
    sender_id TEXT NOT NULL,
    content TEXT NOT NULL,
    type TEXT DEFAULT 'text',
    created_at INTEGER DEFAULT (strftime('%s','now')),
    read_by TEXT DEFAULT '[]',
    FOREIGN KEY (conversation_id) REFERENCES conversations(id),
    FOREIGN KEY (sender_id) REFERENCES users(id)
  );

  CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_conv_members_user ON conversation_members(user_id);
`);

// Middleware
app.use(express.json());
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public')));

const sessionMiddleware = session({
  secret: process.env.SESSION_SECRET || 'messenger-secret-key-' + uuidv4(),
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 30 * 24 * 60 * 60 * 1000 } // 30 days
});
app.use(sessionMiddleware);

io.engine.use(sessionMiddleware);

// Avatar colors
const COLORS = ['#6C63FF', '#FF6584', '#43AA8B', '#F8961E', '#577590', '#F94144', '#90BE6D', '#4ECDC4'];

// Auth middleware
function requireAuth(req, res, next) {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Not authenticated' });
  }
  next();
}

// Prepared statements
const stmts = {
  findUserByUsername: db.prepare('SELECT * FROM users WHERE username = ?'),
  findUserById: db.prepare('SELECT id, username, display_name, avatar_color, status, last_seen FROM users WHERE id = ?'),
  createUser: db.prepare('INSERT INTO users (id, username, display_name, password_hash, avatar_color) VALUES (?, ?, ?, ?, ?)'),
  updateStatus: db.prepare('UPDATE users SET status = ?, last_seen = ? WHERE id = ?'),
  searchUsers: db.prepare('SELECT id, username, display_name, avatar_color, status, last_seen FROM users WHERE (username LIKE ? OR display_name LIKE ?) AND id != ? LIMIT 20'),
  createConversation: db.prepare('INSERT INTO conversations (id, type, name) VALUES (?, ?, ?)'),
  addMember: db.prepare('INSERT OR IGNORE INTO conversation_members (conversation_id, user_id) VALUES (?, ?)'),
  getConversations: db.prepare(`
    SELECT c.*, cm.user_id as member_id
    FROM conversations c
    JOIN conversation_members cm ON c.id = cm.conversation_id
    WHERE c.id IN (
      SELECT conversation_id FROM conversation_members WHERE user_id = ?
    )
    ORDER BY c.created_at DESC
  `),
  getMessages: db.prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC LIMIT 200'),
  getRecentMessages: db.prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at DESC LIMIT 1'),
  createMessage: db.prepare('INSERT INTO messages (id, conversation_id, sender_id, content, type, created_at) VALUES (?, ?, ?, ?, ?, ?)'),
  findDirectConversation: db.prepare(`
    SELECT c.id FROM conversations c
    WHERE c.type = 'direct'
    AND c.id IN (SELECT conversation_id FROM conversation_members WHERE user_id = ?)
    AND c.id IN (SELECT conversation_id FROM conversation_members WHERE user_id = ?)
  `),
  getConversationMembers: db.prepare('SELECT user_id FROM conversation_members WHERE conversation_id = ?'),
  getAllUsers: db.prepare('SELECT id, username, display_name, avatar_color, status, last_seen FROM users WHERE id != ? ORDER BY display_name ASC'),
  updateReadBy: db.prepare('UPDATE messages SET read_by = ? WHERE id = ?'),
  getUnreadCount: db.prepare(`
    SELECT COUNT(*) as count FROM messages 
    WHERE conversation_id = ? AND sender_id != ? 
    AND read_by NOT LIKE ?
  `),
};

// ============ AUTH ROUTES ============

app.post('/api/auth/register', (req, res) => {
  try {
    const { username, displayName, password } = req.body;
    if (!username || !password || !displayName) {
      return res.status(400).json({ error: 'All fields are required' });
    }
    if (username.length < 3) {
      return res.status(400).json({ error: 'Username must be at least 3 characters' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }
    const existing = stmts.findUserByUsername.get(username.toLowerCase());
    if (existing) {
      return res.status(400).json({ error: 'Username already taken' });
    }
    const id = uuidv4();
    const hash = bcrypt.hashSync(password, 10);
    const color = COLORS[Math.floor(Math.random() * COLORS.length)];
    stmts.createUser.run(id, username.toLowerCase(), displayName, hash, color);
    req.session.userId = id;
    const user = stmts.findUserById.get(id);
    res.json({ user });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/auth/login', (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password required' });
    }
    const user = stmts.findUserByUsername.get(username.toLowerCase());
    if (!user || !bcrypt.compareSync(password, user.password_hash)) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }
    req.session.userId = user.id;
    const safeUser = stmts.findUserById.get(user.id);
    res.json({ user: safeUser });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/auth/logout', (req, res) => {
  if (req.session.userId) {
    stmts.updateStatus.run('offline', Math.floor(Date.now() / 1000), req.session.userId);
  }
  req.session.destroy();
  res.json({ success: true });
});

app.get('/api/auth/me', (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Not authenticated' });
  }
  const user = stmts.findUserById.get(req.session.userId);
  if (!user) return res.status(401).json({ error: 'User not found' });
  res.json({ user });
});

// ============ USER ROUTES ============

app.get('/api/users/search', requireAuth, (req, res) => {
  const { q } = req.query;
  if (!q) return res.json({ users: [] });
  const pattern = `%${q}%`;
  const users = stmts.searchUsers.all(pattern, pattern, req.session.userId);
  res.json({ users });
});

app.get('/api/users', requireAuth, (req, res) => {
  const users = stmts.getAllUsers.all(req.session.userId);
  res.json({ users });
});

// ============ CONVERSATION ROUTES ============

app.get('/api/conversations', requireAuth, (req, res) => {
  try {
    const userId = req.session.userId;
    const rows = stmts.getConversations.all(userId);

    const convMap = {};
    for (const row of rows) {
      if (!convMap[row.id]) {
        convMap[row.id] = {
          id: row.id,
          type: row.type,
          name: row.name,
          created_at: row.created_at,
          members: [],
          lastMessage: null,
          unreadCount: 0
        };
      }
      if (row.member_id) {
        const memberInfo = stmts.findUserById.get(row.member_id);
        if (memberInfo) convMap[row.id].members.push(memberInfo);
      }
    }

    const conversations = Object.values(convMap);
    for (const conv of conversations) {
      const lastMsg = stmts.getRecentMessages.get(conv.id);
      conv.lastMessage = lastMsg || null;
      const unread = stmts.getUnreadCount.get(conv.id, userId, `%${userId}%`);
      conv.unreadCount = unread ? unread.count : 0;
    }

    conversations.sort((a, b) => {
      const aTime = a.lastMessage ? a.lastMessage.created_at : a.created_at;
      const bTime = b.lastMessage ? b.lastMessage.created_at : b.created_at;
      return bTime - aTime;
    });

    res.json({ conversations });
  } catch (err) {
    console.error('Get conversations error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/conversations/direct', requireAuth, (req, res) => {
  try {
    const { userId: targetUserId } = req.body;
    const myId = req.session.userId;

    if (targetUserId === myId) {
      return res.status(400).json({ error: 'Cannot message yourself' });
    }

    const existing = stmts.findDirectConversation.get(myId, targetUserId);
    if (existing) {
      return res.json({ conversationId: existing.id });
    }

    const convId = uuidv4();
    stmts.createConversation.run(convId, 'direct', null);
    stmts.addMember.run(convId, myId);
    stmts.addMember.run(convId, targetUserId);

    res.json({ conversationId: convId });
  } catch (err) {
    console.error('Create conversation error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/conversations/group', requireAuth, (req, res) => {
  try {
    const { name, memberIds } = req.body;
    const myId = req.session.userId;

    if (!name) return res.status(400).json({ error: 'Group name is required' });
    if (!memberIds || memberIds.length < 1) {
      return res.status(400).json({ error: 'At least one member required' });
    }

    const convId = uuidv4();
    stmts.createConversation.run(convId, 'group', name);
    stmts.addMember.run(convId, myId);
    for (const memberId of memberIds) {
      stmts.addMember.run(convId, memberId);
    }

    res.json({ conversationId: convId });
  } catch (err) {
    console.error('Create group error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ============ MESSAGE ROUTES ============

app.get('/api/messages/:conversationId', requireAuth, (req, res) => {
  try {
    const messages = stmts.getMessages.all(req.params.conversationId);
    res.json({ messages });
  } catch (err) {
    console.error('Get messages error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ============ SOCKET.IO ============

const onlineUsers = new Map(); // userId -> Set of socketIds

io.on('connection', (socket) => {
  const session = socket.request.session;
  const userId = session?.userId;

  if (!userId) {
    socket.disconnect();
    return;
  }

  // Track online status
  if (!onlineUsers.has(userId)) {
    onlineUsers.set(userId, new Set());
  }
  onlineUsers.get(userId).add(socket.id);

  stmts.updateStatus.run('online', Math.floor(Date.now() / 1000), userId);
  io.emit('user:status', { userId, status: 'online' });

  // Join user's conversation rooms
  const convRows = stmts.getConversations.all(userId);
  const convIds = new Set();
  for (const row of convRows) {
    convIds.add(row.id);
  }
  for (const convId of convIds) {
    socket.join(`conv:${convId}`);
  }

  // Handle sending messages
  socket.on('message:send', (data) => {
    try {
      const { conversationId, content, type = 'text' } = data;
      if (!content || !conversationId) return;

      const msgId = uuidv4();
      const now = Math.floor(Date.now() / 1000);
      stmts.createMessage.run(msgId, conversationId, userId, content, type, now);

      const message = {
        id: msgId,
        conversation_id: conversationId,
        sender_id: userId,
        content,
        type,
        created_at: now,
        read_by: '[]'
      };

      const sender = stmts.findUserById.get(userId);
      io.to(`conv:${conversationId}`).emit('message:new', { message, sender });

      // Make sure all members are in the room
      const members = stmts.getConversationMembers.all(conversationId);
      for (const member of members) {
        if (onlineUsers.has(member.user_id)) {
          for (const sid of onlineUsers.get(member.user_id)) {
            const memberSocket = io.sockets.sockets.get(sid);
            if (memberSocket) {
              memberSocket.join(`conv:${conversationId}`);
            }
          }
        }
      }
    } catch (err) {
      console.error('Message send error:', err);
    }
  });

  // Handle typing indicator
  socket.on('typing:start', (data) => {
    const user = stmts.findUserById.get(userId);
    socket.to(`conv:${data.conversationId}`).emit('typing:update', {
      conversationId: data.conversationId,
      userId,
      displayName: user?.display_name,
      isTyping: true
    });
  });

  socket.on('typing:stop', (data) => {
    socket.to(`conv:${data.conversationId}`).emit('typing:update', {
      conversationId: data.conversationId,
      userId,
      isTyping: false
    });
  });

  // Handle message read
  socket.on('message:read', (data) => {
    try {
      const { messageId } = data;
      const msg = db.prepare('SELECT * FROM messages WHERE id = ?').get(messageId);
      if (msg) {
        let readBy = JSON.parse(msg.read_by || '[]');
        if (!readBy.includes(userId)) {
          readBy.push(userId);
          stmts.updateReadBy.run(JSON.stringify(readBy), messageId);
          io.to(`conv:${msg.conversation_id}`).emit('message:read', { messageId, userId });
        }
      }
    } catch (err) {
      console.error('Message read error:', err);
    }
  });

  // Join a new conversation room
  socket.on('conversation:join', (data) => {
    socket.join(`conv:${data.conversationId}`);
  });

  // Handle disconnect
  socket.on('disconnect', () => {
    if (onlineUsers.has(userId)) {
      onlineUsers.get(userId).delete(socket.id);
      if (onlineUsers.get(userId).size === 0) {
        onlineUsers.delete(userId);
        stmts.updateStatus.run('offline', Math.floor(Date.now() / 1000), userId);
        io.emit('user:status', { userId, status: 'offline' });
      }
    }
  });
});

// Serve SPA
app.get('/{*splat}', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`Messenger running on http://localhost:${PORT}`);
});
