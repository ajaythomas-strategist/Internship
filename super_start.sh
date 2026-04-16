#!/bin/bash

echo "--- 🛠️  Platform Super Start ---"

# Step 1: Kill existing processes on target ports
echo "Cleaning up network ports..."
for port in 8000 8080 5001 5000; do
    pid=$(lsof -t -i:$port)
    if [ -n "$pid" ]; then
        echo "Found process on port $port (PID: $pid). Killing it..."
        kill -9 $pid
    fi
done

# Step 2: Clear Python Cache
echo "Clearing cache..."
find . -type d -name "__pycache__" -exec rm -rf {} +

# Step 3: Run Diagnostics
echo "Running quick environment check..."
python3 diagnose.py

# Step 4: Start Server
echo "-----------------------------------"
echo "🚀 Starting Web Server..."
echo "If this works, visit: http://127.0.0.1:8000"
echo "-----------------------------------"
python3 app.py
