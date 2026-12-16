@echo off
rem Serves this folder on http://127.0.0.1:5174 and opens it (needs Node.js).
cd /d "%~dp0"
start "" http://127.0.0.1:5174
npx --yes http-server . -p 5174 -a 127.0.0.1 -c-1
