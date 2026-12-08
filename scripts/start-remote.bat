@echo off
setlocal
cd /d "%~dp0.."
where node.exe >nul 2>nul || (echo Node.js is required. & pause & exit /b 1)
where cloudflared.exe >nul 2>nul || (echo Cloudflared is required. Open a new command prompt after installation. & pause & exit /b 1)
echo Start the local Firebase server first. Only the protected gateway is tunneled.
echo Do not open or forward ports 9099, 5001, 8080, 9199 or 4000 to the Internet.
start "Ripple private gateway" /D "%CD%" cmd /k node functions/src/remote-gateway.js serve
node functions/src/remote-gateway.js open
if errorlevel 1 (pause & exit /b 1)
echo Check that the gateway window reports port 8787 before continuing.
pause
cloudflared tunnel --url http://127.0.0.1:8787
node functions/src/remote-gateway.js close
echo Tunnel stopped and new registration closed. Close the private gateway window if finished.
pause
