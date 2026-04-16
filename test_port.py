from flask import Flask
import os

app = Flask(__name__)

@app.route('/')
def home():
    return "<h1>✅ Connectivity Test Passed!</h1><p>Your browser is successfully reaching the server on Port 8080.</p>"

if __name__ == "__main__":
    print("--- 🩺 Connectivity Isolation Test ---")
    print("Starting minimalist server on Port 8080...")
    print("Visit: http://localhost:8080")
    app.run(debug=True, host='0.0.0.0', port=8080)
