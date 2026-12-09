@echo off
chcp 65001 > nul
echo ===================================================
echo   CupBack - فتح لوحة تحكم قاعدة البيانات (Prisma Studio)
echo ===================================================
echo.
cd server
echo جاري تشغيل Prisma Studio على http://localhost:5555 ...
call npx prisma studio
pause
