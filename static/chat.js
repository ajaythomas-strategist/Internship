let currentUser = null;
let activeChat = null;

// Mock data to demonstrate UI
const mockContacts = [
    { id: 'u1', name: 'Admin Team', type: 'user', avatar: 'AT', isOnline: true },
    { id: 'u2', name: 'John Doe (Supervisor)', type: 'user', avatar: 'JD', isOnline: false },
    { id: 'u3', name: 'Jane Smith', type: 'user', avatar: 'JS', isOnline: true }
];

const mockGroups = [
    { id: 'g1', name: 'Marketing Interns', type: 'group', avatar: 'MI' },
    { id: 'g2', name: 'Development Squad', type: 'group', avatar: 'DS' }
];

// In-memory mock message store
const mockMessages = {
    'u1': [
        { sender: 'u1', text: 'Hello! Please review the latest approvals.', time: '10:00 AM' },
        { sender: 'me', text: 'I am on it right now.', time: '10:05 AM' }
    ],
    'g1': [
        { sender: 'sys', text: 'Jane Smith added you to the group.', time: 'Yesterday' },
        { sender: 'u3', text: 'Welcome everyone! Check the task board.', time: '9:00 AM' }
    ]
};

document.addEventListener('DOMContentLoaded', () => {
    const userJson = localStorage.getItem('user');
    if (!userJson) {
        window.location.href = '/';
        return;
    }
    currentUser = JSON.parse(userJson);
    
    renderContacts();
    setupEventListeners();
});

function renderContacts(filter = '') {
    const gContainer = document.getElementById('groups-container');
    const dmContainer = document.getElementById('dm-container');
    
    gContainer.innerHTML = '';
    dmContainer.innerHTML = '';
    
    mockGroups.filter(g => g.name.toLowerCase().includes(filter)).forEach(g => {
        gContainer.appendChild(createContactElement(g));
    });
    
    mockContacts.filter(c => c.name.toLowerCase().includes(filter)).forEach(c => {
        dmContainer.appendChild(createContactElement(c));
    });
}

function createContactElement(contact) {
    const div = document.createElement('div');
    div.className = 'contact-item';
    div.id = `contact-${contact.id}`;
    div.onclick = () => selectChat(contact);
    
    const isGroup = contact.type === 'group';
    const lastMsg = mockMessages[contact.id]?.slice(-1)[0]?.text || 'No messages yet';
    
    div.innerHTML = `
        <div class="avatar ${isGroup ? 'group-avatar' : ''}">${contact.avatar}</div>
        <div class="contact-info">
            <div class="contact-name">${contact.name}</div>
            <div class="contact-preview">${lastMsg}</div>
        </div>
    `;
    return div;
}

function selectChat(contact) {
    // UI states
    document.querySelectorAll('.contact-item').forEach(el => el.classList.remove('active'));
    document.getElementById(`contact-${contact.id}`).classList.add('active');
    
    document.getElementById('chat-empty-state').style.display = 'none';
    const activeState = document.getElementById('chat-active-state');
    activeState.style.display = 'flex';
    
    // Header
    const isGroup = contact.type === 'group';
    const av = document.getElementById('active-avatar');
    av.textContent = contact.avatar;
    av.className = `avatar ${isGroup ? 'group-avatar' : ''}`;
    
    document.getElementById('active-name').textContent = contact.name;
    document.getElementById('active-status').textContent = isGroup ? 'Group Chat' : (contact.isOnline ? 'Online' : 'Offline');
    
    activeChat = contact.id;
    renderMessages();
}

function renderMessages() {
    const container = document.getElementById('chat-messages');
    container.innerHTML = '';
    
    const msgs = mockMessages[activeChat] || [];
    
    msgs.forEach(m => {
        const isMe = m.sender === 'me';
        const isSys = m.sender === 'sys';
        
        const wrapper = document.createElement('div');
        wrapper.className = `message-wrapper ${isMe ? 'sent' : 'received'}`;
        
        if (isSys) {
            wrapper.style.alignSelf = 'center';
            wrapper.innerHTML = `<span style="font-size:0.8rem; color:var(--text-muted); background:rgba(255,255,255,0.05); padding:4px 10px; border-radius:10px;">${m.text}</span>`;
        } else {
            let fileHtml = '';
            if (m.file) {
                fileHtml = `
                    <div class="attached-file">
                        <svg viewBox="0 0 24 24"><path d="M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z"/></svg>
                        <span style="font-size:0.8rem;">${m.file}</span>
                    </div>
                `;
            }
            
            wrapper.innerHTML = `
                ${fileHtml}
                <div class="bubble">${m.text}</div>
                <div class="timestamp">${m.time}</div>
            `;
        }
        
        container.appendChild(wrapper);
    });
    
    // Scroll to bottom
    container.scrollTop = container.scrollHeight;
}

function setupEventListeners() {
    // Search filter
    document.getElementById('chat-search').addEventListener('input', (e) => {
        renderContacts(e.target.value.toLowerCase());
    });
    
    // File upload mock simulation
    document.getElementById('file-input').addEventListener('change', (e) => {
        if(e.target.files.length > 0) {
            const fileName = e.target.files[0].name;
            const input = document.getElementById('message-input');
            input.value = `[File attached: ${fileName}] ` + input.value;
        }
    });
    
    // Send message
    document.getElementById('chat-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const input = document.getElementById('message-input');
        const text = input.value.trim();
        
        if (!text || !activeChat) return;
        
        // Check if there's a file attached in text mock
        let fileParam = null;
        let msgText = text;
        const fileMatch = text.match(/\[File attached: (.*?)\]/);
        if (fileMatch) {
            fileParam = fileMatch[1];
            msgText = text.replace(fileMatch[0], '').trim();
            if(!msgText) msgText = "Sent a file";
        }
        
        const newMsg = {
            sender: 'me',
            text: msgText,
            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        };
        if(fileParam) newMsg.file = fileParam;
        
        if (!mockMessages[activeChat]) mockMessages[activeChat] = [];
        mockMessages[activeChat].push(newMsg);
        
        input.value = '';
        renderMessages();
        
        // Update contact list preview text
        renderContacts(document.getElementById('chat-search').value.toLowerCase());
    });
}
