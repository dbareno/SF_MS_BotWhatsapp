# update-compose.ps1
# Reinicia y reconstruye el contenedor con docker compose.
# Requisitos: Docker Desktop instalado y "docker compose" en PATH.

$ErrorActionPreference = "Stop"

# 1) Ruta del proyecto: carpeta que contiene docker-compose.yml
$ProjectDir = "C:\Users\smartapps\Documents\GitHub\MS_BotWhatsapp"

# 2) Cambiar al directorio del proyecto
Set-Location $ProjectDir

# 3) Detener y eliminar contenedores del stack (los volúmenes persisten)
Write-Host "[INFO] docker compose down"
docker compose down

# 4) Reconstruir imagen desde cero y actualizar base
Write-Host "[INFO] docker compose build --no-cache --pull"
docker compose build --pull

# 5) Levantar en segundo plano
Write-Host "[INFO] docker compose up -d"
docker compose up -d

Write-Host "[OK] Proceso completado."
