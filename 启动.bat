@echo off
cd /d "%~dp0"
start "" http://localhost:5228
node server.js 5228
