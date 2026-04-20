// ============ STATE ============
let currentUser = null;
let socket = null;
let conversations = [];
let currentConversation = null;
let allUsers = [];
let selectedGroupMembers = [];
let typingTimeout = null;

// ============ DOM ELEMENTS ============
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

const authScreen = $('#auth-screen');
const chatScreen = $('#chat-screen');
const loginForm = $('#login-form');
const registerForm = $('#register-form');
const chatPlaceholder = $('#chat-placeholder');
const chatView = $('#chat-view');
const messagesContainer = $('#messages-container');
const messageInput = $('#message-input');
const searchInput = $('#search-input');
const searchResults = $('#search-results');
const conversationsList = $('#conversations-list');
const typingIndicator = $('#typing-indicator');
const emojiPicker = $('#emoji-picker');
const groupModal = $('#group-modal');

// ============ EMOJIS ============
const EMOJIS = [
  '😀','😂','😍','🥰','😘','😎','🤩','🥳','😇','🤗',
  '🤔','🤭','🤫','😏','😌','😴','🤤','😋','🤑','🤠',
  '😈','👿','👻','💀','☠️','👽','🤖','💩','😺','😸',
  '❤️','🧡','💛','💚','💙','💜','🖤','🤍','💔','❣️',
  '💕','💞','💓','💗','💖','💝','💘','💌','💟','♥️',
  '👍','👎','👊','✊','🤛','🤜','🤝','👏','🙌','👐',
  '🤲','🙏','✌️','🤟','🤘','👌','🤌','🤏','👈','👉',
  '🔥','⭐','🌟','💫','✨','⚡','💥','💢','💦','💨',
  '🎉','🎊','🎈','🎁','🎀','🏆','🥇','🏅','🎯','🎮',
  '📱','💻','🖥️','📷','🎵','🎶','🎤','🎧','📚','✏️',
  '✅','❌','⭕','💯','‼️','❓','❗','🔔','📌','💡',
  '🌹','🌺','🌸','🌼','🌻','🌷','💐','🍀','🌿','🍁'
];

function initEmojiPicker() {
  const grid = $('.emoji-grid');
  grid.innerHTML = EMOJIS.map(e => `<div class="emoji-item">${e}</div>`).join('');
  grid.addEventListener('click', (ev) => {
    if (ev.target.classList.contains('emoji-item')) {
      messageInput.value += ev.target.textContent;
      messageInput.focus();
      emojiPicker.classList.add('hidden');
    }
  });
}

// ============ AUTH ============
$$('.auth-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    $$('.auth-tab').forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    if (tab.dataset.tab === 'login') {
      loginForm.classList.add('active');
      registerForm.classList.remove('active');
    } else {
      registerForm.classList.add('active');
      loginForm.classList.remove('active');
    }
  });
});

loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const username = $('#login-username').value.trim();
  const password = $('#login-password').value;
  $('#login-error').textContent = '';

  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    currentUser = data.user;
    showChatScreen();
  } catch (err) {
    $('#login-error').textContent = err.message;
  }
});

registerForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const username = $('#reg-username').value.trim();
  const displayName = $('#reg-displayname').value.trim();
  const password = $('#reg-password').value;
  $('#register-error').textContent = '';

  try {
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, displayName, password })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    currentUser = data.user;
    showChatScreen();
  } catch (err) {
    $('#register-error').textContent = err.message;
  }
});

async function checkAuth() {
  try {
    const res = await fetch('/api/auth/me');
    if (res.ok) {
      const data = await res.json();
      currentUser = data.user;
      showChatScreen();
    }
  } catch (e) {
    // Not logged in
  }
}

// ============ CHAT SCREEN ============
function showChatScreen() {
  authScreen.classList.remove('active');
  chatScreen.classList.add('active');

  $('#my-avatar').style.background = currentUser.avatar_color;
  $('#my-avatar').textContent = getInitials(currentUser.display_name);
  $('#my-name').textContent = currentUser.display_name;

  connectSocket();
  loadConversations();
  loadAllUsers();
  initEmojiPicker();
}

// ============ SOCKET ============
function connectSocket() {
  socket = io({ withCredentials: true });

  socket.on('connect', () => {
    console.log('Connected to server');
  });

  socket.on('message:new', (data) => {
    const { message, sender } = data;

    // Update conversation list
    updateConversationLastMessage(message);

    // If in current conversation, show message
    if (currentConversation && message.conversation_id === currentConversation.id) {
      appendMessage(message, sender);
      scrollToBottom();
      // Mark as read
      if (message.sender_id !== currentUser.id) {
        socket.emit('message:read', { messageId: message.id });
      }
    }
  });

  socket.on('user:status', (data) => {
    const { userId, status } = data;
    // Update conversation list
    updateUserStatus(userId, status);
    // Update chat header if viewing this user
    if (currentConversation && currentConversation.type === 'direct') {
      const otherUser = currentConversation.members.find(m => m.id !== currentUser.id);
      if (otherUser && otherUser.id === userId) {
        const statusEl = $('#chat-status');
        statusEl.textContent = status === 'online' ? 'متصل الآن' : 'غير متصل';
        statusEl.className = 'status-text' + (status === 'online' ? ' online' : '');
      }
    }
  });

  socket.on('typing:update', (data) => {
    if (currentConversation && data.conversationId === currentConversation.id) {
      if (data.isTyping) {
        $('#typing-text').textContent = `${data.displayName} يكتب`;
        typingIndicator.classList.remove('hidden');
      } else {
        typingIndicator.classList.add('hidden');
      }
    }
  });

  socket.on('message:read', (data) => {
    const checkEls = document.querySelectorAll(`[data-msg-id="${data.messageId}"] .read-check`);
    checkEls.forEach(el => {
      el.innerHTML = '<i class="fas fa-check-double"></i>';
      el.style.color = '#43AA8B';
    });
  });
}

// ============ CONVERSATIONS ============
async function loadConversations() {
  try {
    const res = await fetch('/api/conversations');
    const data = await res.json();
    conversations = data.conversations;
    renderConversations();
  } catch (err) {
    console.error('Load conversations error:', err);
  }
}

function renderConversations() {
  if (conversations.length === 0) {
    conversationsList.innerHTML = `
      <div class="empty-conversations">
        <i class="fas fa-comment-dots"></i>
        <p>لا توجد محادثات بعد<br>ابحث عن مستخدم لبدء المراسلة</p>
      </div>
    `;
    return;
  }

  conversationsList.innerHTML = conversations.map(conv => {
    const displayInfo = getConversationDisplay(conv);
    const lastMsg = conv.lastMessage;
    const time = lastMsg ? formatTime(lastMsg.created_at) : '';
    const lastMsgText = lastMsg ? truncate(lastMsg.content, 35) : 'لا توجد رسائل';
    const isActive = currentConversation && currentConversation.id === conv.id;

    return `
      <div class="conversation-item ${isActive ? 'active' : ''}" data-conv-id="${conv.id}">
        <div class="avatar" style="background:${displayInfo.color}">${displayInfo.initials}
          ${displayInfo.isOnline ? '<div class="online-dot"></div>' : ''}
        </div>
        <div class="conv-info">
          <div class="conv-name">
            <span>${displayInfo.name}</span>
            <span class="conv-time">${time}</span>
          </div>
          <div class="conv-last-msg">
            <span>${lastMsgText}</span>
            ${conv.unreadCount > 0 ? `<span class="unread-badge">${conv.unreadCount}</span>` : ''}
          </div>
        </div>
      </div>
    `;
  }).join('');

  $$('.conversation-item').forEach(item => {
    item.addEventListener('click', () => {
      const convId = item.dataset.convId;
      const conv = conversations.find(c => c.id === convId);
      if (conv) openConversation(conv);
    });
  });
}

function getConversationDisplay(conv) {
  if (conv.type === 'group') {
    return {
      name: conv.name,
      initials: conv.name.charAt(0),
      color: '#577590',
      isOnline: false
    };
  }
  const otherUser = conv.members.find(m => m.id !== currentUser.id);
  if (!otherUser) return { name: 'محادثة', initials: '?', color: '#888', isOnline: false };
  return {
    name: otherUser.display_name,
    initials: getInitials(otherUser.display_name),
    color: otherUser.avatar_color,
    isOnline: otherUser.status === 'online'
  };
}

async function openConversation(conv) {
  currentConversation = conv;

  chatPlaceholder.style.display = 'none';
  chatView.classList.remove('hidden');

  const display = getConversationDisplay(conv);
  $('#chat-avatar').style.background = display.color;
  $('#chat-avatar').textContent = display.initials;
  $('#chat-avatar').innerHTML = display.initials + (display.isOnline ? '<div class="online-dot"></div>' : '');
  $('#chat-name').textContent = display.name;

  if (conv.type === 'direct') {
    const otherUser = conv.members.find(m => m.id !== currentUser.id);
    const statusEl = $('#chat-status');
    if (otherUser) {
      statusEl.textContent = otherUser.status === 'online' ? 'متصل الآن' : getLastSeen(otherUser.last_seen);
      statusEl.className = 'status-text' + (otherUser.status === 'online' ? ' online' : '');
    }
  } else {
    $('#chat-status').textContent = `${conv.members.length} أعضاء`;
    $('#chat-status').className = 'status-text';
  }

  // Join room
  socket.emit('conversation:join', { conversationId: conv.id });

  // Load messages
  try {
    const res = await fetch(`/api/messages/${conv.id}`);
    const data = await res.json();
    renderMessages(data.messages);
  } catch (err) {
    console.error('Load messages error:', err);
  }

  // Update UI
  renderConversations();

  // Mobile: hide sidebar
  if (window.innerWidth <= 768) {
    $('#sidebar').classList.add('hidden-mobile');
  }
}

function renderMessages(messages) {
  messagesContainer.innerHTML = '';
  let lastDate = '';

  for (const msg of messages) {
    const msgDate = new Date(msg.created_at * 1000).toLocaleDateString('ar');
    if (msgDate !== lastDate) {
      lastDate = msgDate;
      const sep = document.createElement('div');
      sep.className = 'date-separator';
      sep.textContent = formatDate(msg.created_at);
      messagesContainer.appendChild(sep);
    }

    const sender = currentConversation.members.find(m => m.id === msg.sender_id);
    appendMessage(msg, sender);
  }

  scrollToBottom(false);
}

function appendMessage(msg, sender) {
  const isSent = msg.sender_id === currentUser.id;
  const wrapper = document.createElement('div');
  wrapper.className = `message-wrapper ${isSent ? 'sent' : 'received'}`;
  wrapper.dataset.msgId = msg.id;

  const isGroup = currentConversation && currentConversation.type === 'group';
  const senderName = sender ? sender.display_name : '';

  let readStatus = '';
  if (isSent) {
    const readBy = JSON.parse(msg.read_by || '[]');
    const hasBeenRead = readBy.some(id => id !== currentUser.id);
    readStatus = `<span class="read-check">${hasBeenRead ?
      '<i class="fas fa-check-double" style="color:#43AA8B"></i>' :
      '<i class="fas fa-check"></i>'
    }</span>`;
  }

  wrapper.innerHTML = `
    <div class="message-bubble">
      ${!isSent && isGroup ? `<div class="message-sender" style="color:${sender?.avatar_color || '#888'}">${senderName}</div>` : ''}
      <div class="message-text">${escapeHtml(msg.content)}</div>
      <div class="message-time">
        ${readStatus}
        <span>${formatTime(msg.created_at)}</span>
      </div>
    </div>
  `;

  messagesContainer.appendChild(wrapper);
}

function scrollToBottom(smooth = true) {
  setTimeout(() => {
    messagesContainer.scrollTo({
      top: messagesContainer.scrollHeight,
      behavior: smooth ? 'smooth' : 'auto'
    });
  }, 50);
}

function updateConversationLastMessage(message) {
  const conv = conversations.find(c => c.id === message.conversation_id);
  if (conv) {
    conv.lastMessage = message;
    if (message.sender_id !== currentUser.id) {
      if (!currentConversation || currentConversation.id !== message.conversation_id) {
        conv.unreadCount = (conv.unreadCount || 0) + 1;
      }
    }
    // Move to top
    conversations = conversations.filter(c => c.id !== conv.id);
    conversations.unshift(conv);
    renderConversations();
  } else {
    // New conversation, reload
    loadConversations();
  }
}

function updateUserStatus(userId, status) {
  for (const conv of conversations) {
    for (const member of conv.members) {
      if (member.id === userId) {
        member.status = status;
        member.last_seen = Math.floor(Date.now() / 1000);
      }
    }
  }
  renderConversations();
}

// ============ SEND MESSAGE ============
$('#btn-send').addEventListener('click', sendMessage);

messageInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
});

messageInput.addEventListener('input', () => {
  // Auto-resize
  messageInput.style.height = 'auto';
  messageInput.style.height = Math.min(messageInput.scrollHeight, 120) + 'px';

  // Typing indicator
  if (currentConversation) {
    socket.emit('typing:start', { conversationId: currentConversation.id });
    clearTimeout(typingTimeout);
    typingTimeout = setTimeout(() => {
      socket.emit('typing:stop', { conversationId: currentConversation.id });
    }, 2000);
  }
});

function sendMessage() {
  const content = messageInput.value.trim();
  if (!content || !currentConversation) return;

  socket.emit('message:send', {
    conversationId: currentConversation.id,
    content,
    type: 'text'
  });

  messageInput.value = '';
  messageInput.style.height = 'auto';
  socket.emit('typing:stop', { conversationId: currentConversation.id });
}

// ============ SEARCH ============
let searchDebounce = null;

searchInput.addEventListener('input', () => {
  clearTimeout(searchDebounce);
  const q = searchInput.value.trim();

  if (!q) {
    searchResults.classList.add('hidden');
    conversationsList.style.display = '';
    return;
  }

  searchDebounce = setTimeout(async () => {
    try {
      const res = await fetch(`/api/users/search?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      renderSearchResults(data.users);
    } catch (err) {
      console.error('Search error:', err);
    }
  }, 300);
});

function renderSearchResults(users) {
  if (users.length === 0) {
    searchResults.innerHTML = '<div class="empty-conversations"><p>لا نتائج</p></div>';
  } else {
    searchResults.innerHTML = users.map(u => `
      <div class="search-result-item" data-user-id="${u.id}">
        <div class="avatar small" style="background:${u.avatar_color}">${getInitials(u.display_name)}
          ${u.status === 'online' ? '<div class="online-dot"></div>' : ''}
        </div>
        <div>
          <div class="result-name">${u.display_name}</div>
          <div class="result-username">@${u.username}</div>
        </div>
      </div>
    `).join('');

    searchResults.querySelectorAll('.search-result-item').forEach(item => {
      item.addEventListener('click', () => startDirectChat(item.dataset.userId));
    });
  }

  searchResults.classList.remove('hidden');
  conversationsList.style.display = 'none';
}

searchInput.addEventListener('blur', () => {
  setTimeout(() => {
    if (!searchInput.value.trim()) {
      searchResults.classList.add('hidden');
      conversationsList.style.display = '';
    }
  }, 200);
});

async function startDirectChat(userId) {
  try {
    const res = await fetch('/api/conversations/direct', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);

    searchInput.value = '';
    searchResults.classList.add('hidden');
    conversationsList.style.display = '';

    await loadConversations();

    const conv = conversations.find(c => c.id === data.conversationId);
    if (conv) openConversation(conv);
  } catch (err) {
    console.error('Start chat error:', err);
  }
}

// ============ GROUP CHAT ============
$('#btn-new-group').addEventListener('click', () => {
  groupModal.classList.remove('hidden');
  selectedGroupMembers = [];
  renderGroupUsers();
  renderSelectedMembers();
});

$('#close-group-modal').addEventListener('click', () => {
  groupModal.classList.add('hidden');
});

async function loadAllUsers() {
  try {
    const res = await fetch('/api/users');
    const data = await res.json();
    allUsers = data.users;
  } catch (err) {
    console.error('Load users error:', err);
  }
}

function renderGroupUsers(filter = '') {
  const filtered = filter
    ? allUsers.filter(u => u.display_name.includes(filter) || u.username.includes(filter))
    : allUsers;

  const list = $('#group-users-list');
  list.innerHTML = filtered.map(u => {
    const isSelected = selectedGroupMembers.some(m => m.id === u.id);
    return `
      <div class="group-user-item ${isSelected ? 'selected' : ''}" data-user-id="${u.id}">
        <div class="avatar small" style="background:${u.avatar_color}">${getInitials(u.display_name)}</div>
        <div>
          <div style="font-weight:500;font-size:14px">${u.display_name}</div>
          <div style="font-size:12px;color:var(--text-secondary)">@${u.username}</div>
        </div>
      </div>
    `;
  }).join('');

  list.querySelectorAll('.group-user-item').forEach(item => {
    item.addEventListener('click', () => {
      const userId = item.dataset.userId;
      const user = allUsers.find(u => u.id === userId);
      if (!user) return;

      const idx = selectedGroupMembers.findIndex(m => m.id === userId);
      if (idx >= 0) {
        selectedGroupMembers.splice(idx, 1);
      } else {
        selectedGroupMembers.push(user);
      }
      renderGroupUsers(filter);
      renderSelectedMembers();
    });
  });
}

function renderSelectedMembers() {
  const container = $('#selected-members');
  container.innerHTML = selectedGroupMembers.map(m => `
    <div class="selected-member-chip" data-user-id="${m.id}">
      ${m.display_name}
      <i class="fas fa-times" style="font-size:10px"></i>
    </div>
  `).join('');

  container.querySelectorAll('.selected-member-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      selectedGroupMembers = selectedGroupMembers.filter(m => m.id !== chip.dataset.userId);
      renderGroupUsers();
      renderSelectedMembers();
    });
  });
}

$('#group-search-input').addEventListener('input', (e) => {
  renderGroupUsers(e.target.value.trim());
});

$('#btn-create-group').addEventListener('click', async () => {
  const name = $('#group-name-input').value.trim();
  if (!name) return alert('يرجى إدخال اسم المجموعة');
  if (selectedGroupMembers.length === 0) return alert('يرجى اختيار عضو واحد على الأقل');

  try {
    const res = await fetch('/api/conversations/group', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        memberIds: selectedGroupMembers.map(m => m.id)
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);

    groupModal.classList.add('hidden');
    $('#group-name-input').value = '';
    $('#group-search-input').value = '';

    await loadConversations();
    const conv = conversations.find(c => c.id === data.conversationId);
    if (conv) openConversation(conv);
  } catch (err) {
    console.error('Create group error:', err);
    alert(err.message);
  }
});

// ============ EMOJI ============
$('#btn-emoji').addEventListener('click', (e) => {
  e.stopPropagation();
  emojiPicker.classList.toggle('hidden');
});

document.addEventListener('click', (e) => {
  if (!emojiPicker.contains(e.target) && e.target !== $('#btn-emoji')) {
    emojiPicker.classList.add('hidden');
  }
});

// ============ LOGOUT ============
$('#btn-logout').addEventListener('click', async () => {
  try {
    await fetch('/api/auth/logout', { method: 'POST' });
    if (socket) socket.disconnect();
    currentUser = null;
    currentConversation = null;
    conversations = [];
    chatScreen.classList.remove('active');
    authScreen.classList.add('active');
    chatView.classList.add('hidden');
    chatPlaceholder.style.display = '';
  } catch (err) {
    console.error('Logout error:', err);
  }
});

// ============ BACK BUTTON (Mobile) ============
$('#btn-back').addEventListener('click', () => {
  $('#sidebar').classList.remove('hidden-mobile');
  currentConversation = null;
  chatView.classList.add('hidden');
  chatPlaceholder.style.display = '';
  renderConversations();
});

// ============ HELPERS ============
function getInitials(name) {
  if (!name) return '?';
  const parts = name.split(' ');
  if (parts.length >= 2) {
    return parts[0].charAt(0) + parts[1].charAt(0);
  }
  return name.charAt(0);
}

function formatTime(timestamp) {
  const date = new Date(timestamp * 1000);
  return date.toLocaleTimeString('ar', { hour: '2-digit', minute: '2-digit' });
}

function formatDate(timestamp) {
  const date = new Date(timestamp * 1000);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);

  if (date.toDateString() === today.toDateString()) return 'اليوم';
  if (date.toDateString() === yesterday.toDateString()) return 'أمس';
  return date.toLocaleDateString('ar', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
}

function getLastSeen(timestamp) {
  if (!timestamp) return 'غير متصل';
  const now = Math.floor(Date.now() / 1000);
  const diff = now - timestamp;

  if (diff < 60) return 'آخر ظهور: الآن';
  if (diff < 3600) return `آخر ظهور: منذ ${Math.floor(diff / 60)} دقيقة`;
  if (diff < 86400) return `آخر ظهور: منذ ${Math.floor(diff / 3600)} ساعة`;
  return `آخر ظهور: ${new Date(timestamp * 1000).toLocaleDateString('ar')}`;
}

function truncate(str, len) {
  if (!str) return '';
  return str.length > len ? str.substring(0, len) + '...' : str;
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML.replace(/\n/g, '<br>');
}

// ============ INIT ============
checkAuth();
