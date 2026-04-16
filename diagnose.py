import socket
import sys
import os

def check_port(port):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        return s.connect_ex(('127.0.0.1', port)) != 0

def check_dependencies():
    libs = ['flask', 'gspread', 'google.oauth2', 'dotenv']
    missing = []
    for lib in libs:
        try:
            __import__(lib.replace('-', '_'))
        except ImportError:
            missing.append(lib)
    return missing

if __name__ == "__main__":
    print("--- 🩺 System Diagnosis ---")
    
    # Check Python Version
    print(f"Python Version: {sys.version.split()[0]}")
    
    # Check Dependencies
    missing = check_dependencies()
    if missing:
        print(f"❌ Missing Libraries: {', '.join(missing)}")
    else:
        print("✅ All dependencies found.")
    
    # Check Port 8000
    if check_port(8000):
        print("✅ Port 8000 is available.")
    else:
        print("❌ Port 8000 is occupied. Try closing other apps.")
    
    # Check Credentials
    creds_path = os.path.join(os.getcwd(), 'credentials.json')
    if os.path.exists(creds_path):
        print("✅ credentials.json found.")
    else:
        print("⚠️ credentials.json not found in root.")

    print("\n--- Next Steps ---")
    print("Run `python3 app.py` and visit http://127.0.0.1:8000")
