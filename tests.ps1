# Automated Integration and Security Test Suite for InfinityCalc Backend
# Run this script in PowerShell to verify backend security and REST APIs.

Write-Host "=============================================" -ForegroundColor Cyan
Write-Host "  INFINITYCALC BACKEND AUTOMATED TEST SUITE   " -ForegroundColor Cyan
Write-Host "=============================================" -ForegroundColor Cyan

# 1. Start Server as a Background Process
$serverScript = "$PSScriptRoot\src\backend\server.ps1"
if (-not (Test-Path $serverScript)) {
    Write-Error "Could not find server script at $serverScript!"
    Exit 1
}

# Clean database files if they exist for a clean test run
$usersDb = "$PSScriptRoot\src\backend\db_users.json"
$historyDb = "$PSScriptRoot\src\backend\db_history.json"
if (Test-Path $usersDb) { Remove-Item $usersDb }
if (Test-Path $historyDb) { Remove-Item $historyDb }

Write-Host "[*] Booting up backend server job..." -ForegroundColor Yellow
$serverJob = Start-Job -ScriptBlock {
    param($scriptPath)
    Set-Location (Split-Path $scriptPath)
    & $scriptPath
} -ArgumentList $serverScript

# Wait for server to warm up and listen on port 5000
Start-Sleep -Seconds 3

# Test Runner Config
$apiBase = "http://localhost:5000"
$sessionToken = ""
$testsRun = 0
$testsPassed = 0

# --- Helper Request Wrapper ---
# Disables Keep-Alive to prevent connection reset issues under high-frequency test queries
function Send-TestRequest($endpoint, $method, $body = $null, $token = $null) {
    $uri = "$apiBase$endpoint"
    $headers = @{}
    if ($token) {
        $headers.Add("Authorization", "Bearer $token")
    }
    
    $params = @{
        Uri = $uri
        Method = $method
        Headers = $headers
        DisableKeepAlive = $true
        UseBasicParsing = $true
        TimeoutSec = 10
    }
    if ($body) {
        $params.Add("Body", $body)
        $params.Add("ContentType", "application/json")
    }
    
    Invoke-WebRequest @params
}

function Assert-Equal($actual, $expected, $testName) {
    $global:testsRun++
    if ($actual -eq $expected) {
        $global:testsPassed++
        Write-Host "  [PASS] $testName" -ForegroundColor Green
    } else {
        Write-Host "  [FAIL] $testName (Expected: '$expected', Got: '$actual')" -ForegroundColor Red
    }
}

try {
    # Verify the server is actually responding
    Write-Host "[*] Ping testing server port..." -ForegroundColor Yellow
    $ping = Send-TestRequest -endpoint "/" -method "Get"
    Assert-Equal $ping.StatusCode 200 "Server static server is online"

    # --- 1. USER REGISTRATION TESTS ---
    Write-Host "`n[*] Running Authentication APIs..." -ForegroundColor Yellow
    
    # Successful Registration
    $regBody = @{ username = "tester1"; password = "password123" } | ConvertTo-Json
    $regRes = Send-TestRequest -endpoint "/api/auth/register" -method "Post" -body $regBody
    Assert-Equal $regRes.StatusCode 201 "Register new user 'tester1'"
    
    $regData = $regRes.Content | ConvertFrom-Json
    Assert-Equal $regData.success $true "Register response shows success: true"

    # Block Duplicate Registration
    try {
        Send-TestRequest -endpoint "/api/auth/register" -method "Post" -body $regBody
        Assert-Equal "Duplicate allowed" "Blocked" "Block duplicate registrations"
    } catch {
        $errData = $_.Exception.Response.StatusCode
        Assert-Equal $errData 400 "Block duplicate registrations (returns 400 Bad Request)"
    }

    # Block Bad Inputs (Short credentials)
    $badRegBody = @{ username = "te"; password = "pas" } | ConvertTo-Json
    try {
        Send-TestRequest -endpoint "/api/auth/register" -method "Post" -body $badRegBody
        Assert-Equal "Short credentials allowed" "Blocked" "Block short credentials"
    } catch {
        $errCode = $_.Exception.Response.StatusCode
        Assert-Equal $errCode 400 "Block short credentials (returns 400)"
    }

    # --- 2. LOGIN AND SESSION TESTS ---
    # Login with wrong password
    $badLoginBody = @{ username = "tester1"; password = "wrongpassword" } | ConvertTo-Json
    try {
        Send-TestRequest -endpoint "/api/auth/login" -method "Post" -body $badLoginBody
        Assert-Equal "Login allowed" "Blocked" "Block login with wrong password"
    } catch {
        $errCode = $_.Exception.Response.StatusCode
        Assert-Equal $errCode 400 "Block invalid password logins (returns 400)"
    }

    # Login Success
    $loginBody = @{ username = "tester1"; password = "password123" } | ConvertTo-Json
    $loginRes = Send-TestRequest -endpoint "/api/auth/login" -method "Post" -body $loginBody
    Assert-Equal $loginRes.StatusCode 200 "Login with correct password"
    
    $loginData = $loginRes.Content | ConvertFrom-Json
    Assert-Equal $loginData.success $true "Login response success equals true"
    
    # Store dynamic token for subsequent authenticated tests
    $sessionToken = $loginData.token
    Write-Host "  -> Acquired Session Token: $sessionToken" -ForegroundColor DarkCyan

    # --- 3. MATH ENGINE & SECURITY EVALUATION TESTS ---
    Write-Host "`n[*] Running Mathematical Engine & Security Sandboxing..." -ForegroundColor Yellow
    
    # Basic Calculation
    $calc1 = @{ expression = "12 * (3 + 4) - 5" } | ConvertTo-Json
    $calc1Res = Send-TestRequest -endpoint "/api/calculations" -method "Post" -body $calc1
    $calc1Data = $calc1Res.Content | ConvertFrom-Json
    Assert-Equal $calc1Data.result "79" "Basic calculation: 12 * (3 + 4) - 5 = 79"

    # Floating point precision & PEMDAS
    $calc2 = @{ expression = "0.1 + 0.2" } | ConvertTo-Json
    $calc2Res = Send-TestRequest -endpoint "/api/calculations" -method "Post" -body $calc2
    $calc2Data = $calc2Res.Content | ConvertFrom-Json
    Assert-Equal $calc2Data.result "0.3" "Floating-point precision rounding: 0.1 + 0.2 = 0.3"

    # Advanced Scientific functions
    $calc3 = @{ expression = "sin(pi / 2) * 5 + cos(0)" } | ConvertTo-Json
    $calc3Res = Send-TestRequest -endpoint "/api/calculations" -method "Post" -body $calc3
    $calc3Data = $calc3Res.Content | ConvertFrom-Json
    Assert-Equal $calc3Data.result "6" "Scientific functions: sin(pi/2)*5 + cos(0) = 6"

    # Divide by zero error
    $calc4 = @{ expression = "10 / (5 - 5)" } | ConvertTo-Json
    try {
        Send-TestRequest -endpoint "/api/calculations" -method "Post" -body $calc4
        Assert-Equal "Divide-by-zero success" "Failure" "Catch divide by zero error"
    } catch {
        $errCode = $_.Exception.Response.StatusCode
        Assert-Equal $errCode 400 "Catch divide by zero error (returns 400)"
    }

    # Modulo by zero error
    $calc5 = @{ expression = "10 % 0" } | ConvertTo-Json
    try {
        Send-TestRequest -endpoint "/api/calculations" -method "Post" -body $calc5
        Assert-Equal "Modulo success" "Failure" "Catch modulo by zero error"
    } catch {
        $errCode = $_.Exception.Response.StatusCode
        Assert-Equal $errCode 400 "Catch modulo by zero error (returns 400)"
    }

    # Square root negative error
    $calcSq = @{ expression = "sqrt(-4)" } | ConvertTo-Json
    try {
        Send-TestRequest -endpoint "/api/calculations" -method "Post" -body $calcSq
        Assert-Equal "Sqrt negative success" "Failure" "Catch square root of negative numbers"
    } catch {
        $errCode = $_.Exception.Response.StatusCode
        Assert-Equal $errCode 400 "Catch negative square root (returns 400)"
    }

    # SECURITY SHIELD 1: Disallowed characters (prevent Process injection)
    $maliciousChars = @{ expression = "[System.Diagnostics.Process]::Start('calc.exe')" } | ConvertTo-Json
    try {
        Send-TestRequest -endpoint "/api/calculations" -method "Post" -body $maliciousChars
        Assert-Equal "Malicious execution succeeded" "Blocked" "Block non-whitelisted characters"
    } catch {
        $errCode = $_.Exception.Response.StatusCode
        $respData = $_.Exception.Response.GetResponseStream()
        $reader = New-Object System.IO.StreamReader($respData)
        $respContent = $reader.ReadToEnd()
        Write-Host "  -> DEBUG (Chars Block): $respContent" -ForegroundColor Yellow
        
        Assert-Equal $errCode 400 "Block non-whitelisted characters (returns 400)"
        $isAlert = $respContent.Contains("Security Alert")
        Assert-Equal $isAlert $true "Verify Security Alert message returned for bad characters"
    }

    # SECURITY SHIELD 2: Disallowed words/identifiers (prevent environment reading)
    $maliciousWords = @{ expression = "System" } | ConvertTo-Json
    try {
        Send-TestRequest -endpoint "/api/calculations" -method "Post" -body $maliciousWords
        Assert-Equal "Malicious identifiers allowed" "Blocked" "Block unauthorized alphabetical identifiers"
    } catch {
        $errCode = $_.Exception.Response.StatusCode
        $respData = $_.Exception.Response.GetResponseStream()
        $reader = New-Object System.IO.StreamReader($respData)
        $respContent = $reader.ReadToEnd()
        Write-Host "  -> DEBUG (Words Block): $respContent" -ForegroundColor Yellow
        
        Assert-Equal $errCode 400 "Block unauthorized identifiers (returns 400)"
        $isAlert = $respContent.Contains("Security Alert")
        Assert-Equal $isAlert $true "Verify Security Alert message returned for unauthorized words"
    }

    # --- 4. PERSISTENT HISTORY SYNC TESTS ---
    Write-Host "`n[*] Running History Sync & Middleware APIs..." -ForegroundColor Yellow

    # Get history without token (Should be blocked)
    try {
        Send-TestRequest -endpoint "/api/calculations/history" -method "Get"
        Assert-Equal "History retrieved" "Blocked" "Block history fetches without auth token"
    } catch {
        $errCode = $_.Exception.Response.StatusCode
        Assert-Equal $errCode 401 "Unauthenticated history returns 401 Unauthorized"
    }

    # Send calculation WITH token to populate user history
    $calcHistoryBody = @{ expression = "3 * 10 - 2"; isGraph = $false } | ConvertTo-Json
    $calcHistRes = Send-TestRequest -endpoint "/api/calculations" -method "Post" -body $calcHistoryBody -token $sessionToken
    Assert-Equal $calcHistRes.StatusCode 200 "Calculate and sync expression: 3 * 10 - 2"

    # Retrieve logged calculations
    $histRes = Send-TestRequest -endpoint "/api/calculations/history" -method "Get" -token $sessionToken
    Assert-Equal $histRes.StatusCode 200 "Retrieve user synced history log"
    
    $histList = @($histRes.Content | ConvertFrom-Json)
    Assert-Equal $histList.Count 1 "History feed contains exactly 1 synced record"
    Assert-Equal $histList[0].expression "3 * 10 - 2" "History record matches: 3 * 10 - 2"
    Assert-Equal $histList[0].result "28" "History record matches result: 28"

    # Clear calculation logs
    $clearRes = Send-TestRequest -endpoint "/api/calculations/history" -method "Delete" -token $sessionToken
    Assert-Equal $clearRes.StatusCode 200 "Clear history database"

    # Verify history database is now empty
    $verifyRes = Send-TestRequest -endpoint "/api/calculations/history" -method "Get" -token $sessionToken
    $verifyList = @($verifyRes.Content | ConvertFrom-Json)
    Assert-Equal $verifyList.Count 0 "Verify history database is fully cleared"

} catch {
    Write-Error "Test Suite encountered an unexpected exception: $_"
} finally {
    # 5. Tear down and terminate the background server job
    Write-Host "`n[*] Tearing down server and terminating jobs..." -ForegroundColor Yellow
    Write-Host "`n=== SERVER LOGS ===" -ForegroundColor Yellow
    Receive-Job -Job $serverJob | Out-String | Write-Host -ForegroundColor Gray
    Write-Host "===================" -ForegroundColor Yellow
    Stop-Job $serverJob
    Remove-Job $serverJob
    
    $color = "Red"
    if ($testsPassed -eq $testsRun) { $color = "Green" }
    Write-Host "`n=============================================" -ForegroundColor Cyan
    Write-Host "  TEST RESULTS: $testsPassed / $testsRun PASSED" -ForegroundColor $color
    Write-Host "=============================================" -ForegroundColor Cyan
}
