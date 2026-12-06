@echo off
title KelasKita — Emulator APK Android (Firebase Live)
echo Menjalankan server lokal Emulator KelasKita di http://localhost:8484 ...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-emulator-server.ps1"
pause
