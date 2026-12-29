@echo off
cd /d "%~dp0"
echo Starting SS14 Mapper...
start "" http://localhost:5174
npm run dev
