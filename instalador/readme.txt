executar o powershell como adm 
cd C:\sistema\Controle_de_Ponto\instalador
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force
.\instalar.ps1

cd C:\Controle_de_Ponto\app
C:\Controle_de_Ponto\runtime\node\node.exe scripts\inicializar-producao.js --confirmar