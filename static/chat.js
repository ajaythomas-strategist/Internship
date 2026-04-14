let currentUser = null;
let activeChat = null;
let isGroupChat = false;

document.addEventListener('DOMContentLoaded', () => {
    const userJson = localStorage.getItem('user');
    if (!userJson) {
        window.location.href = '/';
        return;
    }
    currentUser = JSON.parse(userJson);
    
    renderContacts();
    setupEventListeners();
    
    // Poll for new messages every 5 seconds
    setInterval(() => {
        if(activeChat) renderMessages();
    }, 5000);
});

async function renderContacts(filter = '') {
    const gContainer = document.getElementById('groups-container');
    const dmContainer = document.getElementById('dm-container');
    
    try {
        const res = await fetch(`/api/chat/contacts?user_id=${currentUser.id}`);
        const contacts = await res.json();
        
        gContainer.innerHTML = '';
        dmContainer.innerHTML = '';
        
        contacts.filter(c => c.name.toLowerCase().includes(filter)).forEach(c => {
            const el = createContactElement(c);
            if(c.type === 'group') gContainer.appendChild(el);
            else dmContainer.appendChild(el);
        });
    } catch(err) { console.error(err); }
}

function createContactElement(contact) {
    const div = document.createElement('div');
    div.className = 'contact-item';
    div.id = `contact-${contact.id}`;
    div.onclick = () => selectChat(contact);
    
    const isGroup = contact.type === 'group';
    
    div.innerHTML = `
        <div class="avatar ${isGroup ? 'group-avatar' : ''}">${contact.avatar}</div>
        <div class="contact-info">
            <div class="contact-name">${contact.name}</div>
            <div class="contact-preview">${isGroup ? 'Group Chat' : 'Member'}</div>
        </div>
    `;
    return div;
}

async function selectChat(contact) {
    document.querySelectorAll('.contact-item').forEach(el => el.classList.remove('active'));
    document.getElementById(`contact-${contact.id}`).classList.add('active');
    
    document.getElementById('chat-empty-state').style.display = 'none';
    const activeState = document.getElementById('chat-active-state');
    activeState.style.display = 'flex';
    
    const isGroup = contact.type === 'group';
    isGroupChat = isGroup;
    const av = document.getElementById('active-avatar');
    av.textContent = contact.avatar;
    av.className = `avatar ${isGroup ? 'group-avatar' : ''}`;
    
    document.getElementById('active-name').textContent = contact.name;
    document.getElementById('active-status').textContent = isGroup ? 'Group Chat' : 'Direct Message';
    
    activeChat = contact.id;
    renderMessages();
}

async function renderMessages() {
    const container = document.getElementById('chat-messages');
    
    let url = `/api/chat/messages?user_id=${currentUser.id}`;
    if(isGroupChat) {
        url += `&group_id=${activeChat.replace('g','')}`;
    } else {
        url += `&other_id=${activeChat}`;
    }
    
    try {
        const res = await fetch(url);
        const msgs = await res.json();
        
        container.innerHTML = '';
        msgs.forEach(m => {
            const isMe = str(m.SenderID) === str(currentUser.id);
            const wrapper = document.createElement('div');
            wrapper.className = `message-wrapper ${isMe ? 'sent' : 'received'}`;
            wrapper.innerHTML = `
                <div class="bubble">${m.Message}</div>
                <div class="timestamp">${m.Timestamp}</div>
            `;
            container.appendChild(wrapper);
        });
        container.scrollTop = container.scrollHeight;
    } catch(err) { console.error(err); }
}

function str(val) { return String(val); }

function setupEventListeners() {
    document.getElementById('chat-search').addEventListener('input', (e) => {
        renderContacts(e.target.value.toLowerCase());
    });
    
    document.getElementById('chat-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const input = document.getElementById('message-input');
        const text = input.value.trim();
        if (!text || !activeChat) return;
        
        const payload = {
            sender_id: currentUser.id,
            text: text
        };
        if(isGroupChat) payload.group_id = activeChat.replace('g','');
        else payload.receiver_id = activeChat;
        
        try {
            await fetch('/api/chat/messages', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify(payload)
            });
            input.value = '';
            renderMessages();
        } catch(err) { alert('Failed to send'); }
    });
}
