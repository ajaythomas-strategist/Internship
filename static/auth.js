document.addEventListener('DOMContentLoaded', () => {
    // If user is already logged in, redirect to dashboard
    const user = localStorage.getItem('user');
    if (user) {
        window.location.href = '/dashboard';
    }
});

function togglePanel(panelId) {
    document.querySelectorAll('.auth-container').forEach(panel => {
        panel.classList.add('hidden');
        panel.classList.remove('animate');
    });
    const target = document.getElementById(panelId);
    target.classList.remove('hidden');
    // Trigger reflow for animation
    void target.offsetWidth;
    target.classList.add('animate');
    clearMessages();
}

function clearMessages() {
    document.querySelectorAll('.message').forEach(m => {
        m.classList.remove('error', 'success');
        m.textContent = '';
    });
}

function showMessage(panelId, type, text) {
    const msgDiv = document.getElementById(`${panelId}-message`);
    msgDiv.classList.remove('error', 'success');
    msgDiv.classList.add(type);
    msgDiv.textContent = text;
}

document.getElementById('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const identifier = document.getElementById('login-id').value;
    const password = document.getElementById('login-password').value;
    
    try {
        const res = await fetch('/api/login', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({identifier, password})
        });
        const data = await res.json();
        
        if (res.ok) {
            showMessage('login', 'success', 'Login successful! Redirecting...');
            localStorage.setItem('user', JSON.stringify(data.user));
            setTimeout(() => { window.location.href = '/dashboard'; }, 1000);
        } else {
            showMessage('login', 'error', data.error || 'Login failed');
        }
    } catch (err) {
        showMessage('login', 'error', 'Network error occurred.');
    }
});

document.getElementById('signup-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('signup-name').value;
    const identifier = document.getElementById('signup-id').value;
    const password = document.getElementById('signup-password').value;
    
    try {
        const res = await fetch('/api/signup', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({name, identifier, password})
        });
        const data = await res.json();
        
        if (res.ok) {
            showMessage('signup', 'success', 'Account created! Please wait for admin approval.');
            document.getElementById('signup-form').reset();
            setTimeout(() => togglePanel('login-panel'), 2000);
        } else {
            showMessage('signup', 'error', data.error || 'Signup failed');
        }
    } catch (err) {
        showMessage('signup', 'error', 'Network error occurred.');
    }
});

document.getElementById('forgot-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const identifier = document.getElementById('forgot-id').value;
    const new_password = document.getElementById('forgot-password').value;
    
    try {
        const res = await fetch('/api/reset-password', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({identifier, new_password})
        });
        const data = await res.json();
        
        if (res.ok) {
            showMessage('forgot', 'success', 'Password updated successfully!');
            document.getElementById('forgot-form').reset();
            setTimeout(() => togglePanel('login-panel'), 2000);
        } else {
            showMessage('forgot', 'error', data.error || 'Reset failed');
        }
    } catch (err) {
        showMessage('forgot', 'error', 'Network error occurred.');
    }
});
