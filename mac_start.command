#!/bin/bash
cd "$(dirname "$0")"

echo "--- 🛠️  macOS Platform Starter ---"

# Step 1: Force Kill existing processes on port 3000
echo "Cleaning up network..."
pid=$(lsof -t -i:3000)
if [ -n "$pid" ]; then
    kill -9 $pid
fi

# Step 2: Diagnostic Check
if ! command -v python3 &> /dev/null
then
    echo "❌ ERROR: python3 not found! Please install Python from python.org"
    exit
fi

# Step 3: Start Server & Open Browser
echo "🚀 Starting server on Port 3000..."
(sleep 3; open "http://127.0.0.1:3000") &
python3 app.py
