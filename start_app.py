import subprocess
import os
import sys
import time

def kill_port(port):
    try:
        # Use lsof to find PID on port
        result = subprocess.run(['lsof', '-t', f'-i:{port}'], capture_output=True, text=True)
        if result.stdout:
            for pid in result.stdout.strip().split('\n'):
                print(f"Cleaning up old process on port {port} (PID: {pid})...")
                subprocess.run(['kill', '-9', pid])
    except Exception as e:
        print(f"Warning during port cleanup: {e}")

if __name__ == "__main__":
    print("--- 🚀 Platform Master Controller ---")
    
    # 1. Cleanup
    for p in [3000, 8080, 8000, 5001]:
        kill_port(p)
    
    # 2. Verify dependencies
    print("Verifying environment...")
    try:
        import flask
        import gspread
    except ImportError as e:
        print(f"❌ Missing library: {e}. Run 'pip install -r requirements.txt'")
        sys.exit(1)

    # 3. Launch Server
    print("---------------------------------------")
    print("Launching Web Server on Port 3000...")
    print("Visit: http://localhost:3000")
    print("---------------------------------------")
    
    try:
        # Launch using python3 explicitly
        subprocess.run(['python3', 'app.py'])
    except KeyboardInterrupt:
        print("\nStopping server...")
    except Exception as e:
        print(f"❌ Could not start server: {e}")
