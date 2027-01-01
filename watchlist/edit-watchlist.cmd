@echo off
title Watchlist editor
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Get it from https://nodejs.org & pause & exit /b 1)
node local\server.js
if errorlevel 1 pause
