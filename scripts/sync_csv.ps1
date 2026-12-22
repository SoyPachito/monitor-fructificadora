<#
  sync_csv.ps1 — Trae el CSV del Raspberry (misma red local) a este PC.

  No necesita Tailscale ni internet: el Pi y el PC se ven por IP local.
  Copia el registro por SCP (SSH) y, opcionalmente, recalcula el campo
  vectorial de Wolfram con ajustar_campo.py.

  USO RÁPIDO:
    1. Edita los valores por defecto de abajo (PiUser, PiHost, RemotePath).
    2. Configura una vez la llave SSH (ver README/instrucciones del chat) para
       que SCP no pida contraseña.
    3. Ejecuta:
         powershell -File scripts\sync_csv.ps1            # solo copia
         powershell -File scripts\sync_csv.ps1 -Ajustar   # copia y refresca el campo

  Para automatizar cada minuto, regístralo en el Programador de tareas
  (ver el bloque Register-ScheduledTask en las instrucciones).
#>
param(
    # Se usa el hostname mDNS (raspberrypi.local) en vez de la IP: así sigue
    # funcionando aunque el router le cambie la IP por DHCP al Raspberry.
    [string]$PiUser     = "pi",                            # usuario del Raspberry
    [string]$PiHost     = "raspberrypi.local",             # hostname mDNS del Pi
    [string]$RemotePath = "/home/pi/fructificadora/datos_fructificadora.csv",  # ruta del CSV
    [string]$LocalPath  = "..\data\datos_fructificadora.csv",  # destino en este PC (= DATA_CSV)
    [switch]$Ajustar                                      # recalcular el campo tras copiar
)

$ErrorActionPreference = "Stop"
$origen = "{0}@{1}:{2}" -f $PiUser, $PiHost, $RemotePath

Write-Host "[sync] Copiando $origen -> $LocalPath"
& scp.exe -o ConnectTimeout=10 -o BatchMode=yes $origen $LocalPath
if ($LASTEXITCODE -ne 0) {
    Write-Error "[sync] SCP falló (código $LASTEXITCODE). ¿IP/usuario correctos? ¿Llave SSH instalada?"
    exit $LASTEXITCODE
}
Write-Host "[sync] OK. Archivo actualizado."

if ($Ajustar) {
    $script = Join-Path $PSScriptRoot "..\server\ajustar_campo.py"
    $venvPy = Join-Path $PSScriptRoot "..\server\.venv\Scripts\python.exe"
    $py = if (Test-Path $venvPy) { $venvPy } else { "python" }
    Write-Host "[sync] Recalculando el campo vectorial..."
    & $py $script $LocalPath
}
