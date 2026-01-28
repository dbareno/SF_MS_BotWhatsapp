# update-deps.ps1
# Actualiza whatsapp-web.js y puppeteer en el host y regenera package-lock.json

$ErrorActionPreference = "Stop"

# Ruta del proyecto
$ProjectDir = "C:\Users\smartapps\Documents\GitHub\MS_BotWhatsapp"
Set-Location $ProjectDir

Write-Host "[INFO] Actualizando dependencias en el host..."

# Instalar últimas versiones
# Instalar dependencias respetando el package.json (incluyendo github:...)
npm install

# Regenerar node_modules a partir del nuevo package-lock.json
npm ci

Write-Host "[OK] Dependencias actualizadas. package.json y package-lock.json modificados."
