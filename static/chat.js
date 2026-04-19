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
        url += `&group_id=${String(activeChat).replace('g','')}`;
    } else {
        url += `&other_id=${activeChat}`;
    }
    
    try {
        const res = await fetch(url);
        const msgs = await res.json();
        
        container.innerHTML = '';
        msgs.forEach(m => {
            const isMe = String(m.SenderID) === String(currentUser.id);
            const wrapper = document.createElement('div');
            wrapper.className = `message-wrapper ${isMe ? 'sent' : 'received'}`;
            
            // Show sender name in group chat
            let senderNameHtml = '';
            if (isGroupChat && !isMe) {
                senderNameHtml = `<div class="sender-name" style="font-size:0.7rem; color:var(--text-muted); margin-bottom:2px; margin-left:12px;">${m.SenderName || 'Member'}</div>`;
            }

            let fileHtml = '';
            if (m.FileLink) {
                fileHtml = `
                    <div class="attached-file" style="background:rgba(255,255,255,0.1); padding:8px; border-radius:10px; margin-bottom:5px; border:1px solid rgba(255,255,255,0.2);">
                        <a href="${m.FileLink}" target="_blank" style="color:white; text-decoration:none; font-size:0.8rem; display:flex; align-items:center;">
                            <svg viewBox="0 0 24 24" width="16" height="16" style="margin-right:8px;"><path fill="currentColor" d="M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z"/></svg>
                            View Attachment
                        </a>
                    </div>
                `;
            }

            wrapper.innerHTML = `
                ${senderNameHtml}
                ${fileHtml}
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
    
    // File upload logic for chat
    document.getElementById('file-input').addEventListener('change', async (e) => {
        if(e.target.files.length === 0) return;
        const file = e.target.files[0];
        const formData = new FormData();
        formData.append('file', file);
        formData.append('user_id', currentUser.id);
        
        try {
            const res = await fetch('/api/files/upload', {
                method: 'POST',
                body: formData
            });
            const data = await res.json();
            if(res.ok) {
                // Send a message with the file link
                const payload = {
                    sender_id: currentUser.id,
                    text: `Sent a file: ${file.name}`,
                    file_link: data.link
                };
                if(isGroupChat) payload.group_id = activeChat.replace('g','');
                else payload.receiver_id = activeChat;
                
                await fetch('/api/chat/messages', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify(payload)
                });
                renderMessages();
            }
        } catch(err) { alert('Attachment failed'); }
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
