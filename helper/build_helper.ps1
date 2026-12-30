# Builds helper\dist\tara-helper\tara-helper.exe using PyInstaller 6.22.3
# and smoke-tests the frozen binary over stdin/stdout JSON lines.
$ErrorActionPreference = "Stop"

$helperDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$venvPython = Join-Path $helperDir ".venv\Scripts\python.exe"
$venvPyInstaller = Join-Path $helperDir ".venv\Scripts\pyinstaller.exe"
$specFile = Join-Path $helperDir "tara_helper.spec"
$exePath = Join-Path $helperDir "dist\tara-helper\tara-helper.exe"

if (-not (Test-Path $venvPython)) {
    throw "Missing virtual environment Python at $venvPython. Create helper\.venv and install helper\requirements.txt first."
}

Push-Location $helperDir
try {
    Write-Host "[Tara Build] Installing build dependency (requirements-build.txt)..."
    & $venvPython -m pip install -r (Join-Path $helperDir "requirements-build.txt")

    if (-not (Test-Path $venvPyInstaller)) {
        throw "PyInstaller executable not found at $venvPyInstaller after pip install."
    }

    Write-Host "[Tara Build] Building tara-helper.exe (--onedir)..."
    & $venvPyInstaller --noconfirm --clean $specFile

    if (-not (Test-Path $exePath)) {
        throw "Expected frozen helper binary missing at $exePath."
    }

    Write-Host "[Tara Build] Smoke-testing frozen helper with ping..."
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $exePath
    $psi.UseShellExecute = $false
    $psi.RedirectStandardInput = $true
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.CreateNoWindow = $true

    $proc = [System.Diagnostics.Process]::Start($psi)
    $proc.StandardInput.WriteLine('{"id":"smoke","cmd":"ping"}')
    $proc.StandardInput.Close()
    $stdout = $proc.StandardOutput.ReadToEnd()
    $stderr = $proc.StandardError.ReadToEnd()
    if (-not $proc.WaitForExit(15000)) {
        $proc.Kill()
        throw "Frozen tara-helper.exe timed out during ping smoke test."
    }

    if ($proc.ExitCode -ne 0) {
        throw "Frozen tara-helper.exe exited with code $($proc.ExitCode). stderr: $stderr"
    }

    if ($stdout -notmatch '"ok"\s*:\s*true') {
        throw "Frozen tara-helper.exe ping did not return ok:true. stdout: $stdout stderr: $stderr"
    }

    Write-Host "[Tara Build] Smoke test passed: $stdout"
    Write-Host "[Tara Build] Output ready at $exePath"
}
finally {
    Pop-Location
}
