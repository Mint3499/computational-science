# Active REST API and Web Server for the Full-Stack Calculator
# Runs on native Windows PowerShell using .NET HttpListener

# Dynamically add and compile the secure C# MathParser class.
# This Recursive Descent Parser handles PEMDAS, decimals, unary operations, parentheses,
# scientific notation, and scientific functions (sin, cos, tan, sqrt, log, ln, abs).
# It enforces strict character and token whitelisting to eliminate any RCE vectors.
Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Text.RegularExpressions;

public class MathParser {
    private string expression;
    private int pos = 0;
    private char currentChar;

    public MathParser(string expr) {
        if (string.IsNullOrEmpty(expr)) {
            throw new Exception("Expression cannot be empty.");
        }

        // Strict validation: Only allow characters that are valid for mathematical grammar.
        // Spaces are allowed but will be stripped out.
        string sanitized = Regex.Replace(expr, @"\s+", "");
        if (!Regex.IsMatch(sanitized, @"^[0-9a-zA-Z\+\-\*\/\%\^\(\)\.]+$")) {
            throw new Exception("Security Alert: Invalid characters in expression.");
        }
        
        // Extract all alphabetical word blocks (potential variables, functions, or constants)
        var words = Regex.Matches(sanitized, @"[a-zA-Z]+");
        var allowedWords = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
            "sin", "cos", "tan", "sqrt", "log", "ln", "abs", "pi", "e"
        };
        foreach (Match match in words) {
            if (!allowedWords.Contains(match.Value)) {
                throw new Exception("Security Alert: Unauthorized identifier '" + match.Value + "' detected.");
            }
        }

        this.expression = sanitized;
        this.pos = 0;
        if (expression.Length > 0) {
            this.currentChar = expression[0];
        } else {
            this.currentChar = '\0';
        }
    }

    private void Advance() {
        pos++;
        if (pos < expression.Length) {
            currentChar = expression[pos];
        } else {
            currentChar = '\0';
        }
    }

    public double Parse() {
        double result = ParseExpression();
        if (currentChar != '\0') {
            throw new Exception("Syntax Error: Unexpected trailing character '" + currentChar + "'.");
        }
        return result;
    }

    // Expression -> Term (( '+' | '-' ) Term)*
    private double ParseExpression() {
        double result = ParseTerm();
        while (currentChar == '+' || currentChar == '-') {
            char op = currentChar;
            Advance();
            double nextVal = ParseTerm();
            if (op == '+') result += nextVal;
            else result -= nextVal;
        }
        return result;
    }

    // Term -> Factor (( '*' | '/' | '%' ) Factor)*
    private double ParseTerm() {
        double result = ParseFactor();
        while (currentChar == '*' || currentChar == '/' || currentChar == '%') {
            char op = currentChar;
            Advance();
            double nextVal = ParseFactor();
            if (op == '*') {
                result *= nextVal;
            } else if (op == '/') {
                if (nextVal == 0) throw new Exception("Division by zero error.");
                result /= nextVal;
            } else {
                if (nextVal == 0) throw new Exception("Modulo by zero error.");
                result %= nextVal;
            }
        }
        return result;
    }

    // Factor -> Base ( '^' Factor )?
    private double ParseFactor() {
        double result = ParseBase();
        if (currentChar == '^') {
            Advance();
            double exponent = ParseFactor();
            result = Math.Pow(result, exponent);
        }
        return result;
    }

    // Base -> Unary | Number | Constant | Function | '(' Expression ')'
    private double ParseBase() {
        if (currentChar == '-') {
            Advance();
            return -ParseBase();
        }
        if (currentChar == '+') {
            Advance();
            return ParseBase();
        }

        if (currentChar == '(') {
            Advance();
            double result = ParseExpression();
            if (currentChar != ')') {
                throw new Exception("Syntax Error: Unmatched parenthesis. Expected ')'.");
            }
            Advance();
            return result;
        }

        if (char.IsDigit(currentChar) || currentChar == '.') {
            string numStr = "";
            bool decimalSeen = false;
            while (char.IsDigit(currentChar) || (currentChar == '.' && !decimalSeen)) {
                if (currentChar == '.') decimalSeen = true;
                numStr += currentChar;
                Advance();
            }
            if (currentChar == 'e' || currentChar == 'E') {
                string eStr = currentChar.ToString();
                Advance();
                if (currentChar == '+' || currentChar == '-') {
                    eStr += currentChar;
                    Advance();
                }
                while (char.IsDigit(currentChar)) {
                    eStr += currentChar;
                    Advance();
                }
                numStr += eStr;
            }
            try {
                return double.Parse(numStr, System.Globalization.CultureInfo.InvariantCulture);
            } catch {
                throw new Exception("Syntax Error: Invalid number format '" + numStr + "'.");
            }
        }

        if (char.IsLetter(currentChar)) {
            string name = "";
            while (char.IsLetter(currentChar)) {
                name += currentChar;
                Advance();
            }
            name = name.ToLower();

            // Constants
            if (name == "pi") return Math.PI;
            if (name == "e") return Math.E;

            // Functions
            if (currentChar == '(') {
                Advance();
                double arg = ParseExpression();
                if (currentChar != ')') {
                    throw new Exception("Syntax Error: Unmatched parenthesis in function '" + name + "'.");
                }
                Advance();

                switch (name) {
                    case "sin": return Math.Sin(arg);
                    case "cos": return Math.Cos(arg);
                    case "tan": return Math.Tan(arg);
                    case "sqrt":
                        if (arg < 0) throw new Exception("Square root of a negative number is undefined.");
                        return Math.Sqrt(arg);
                    case "log":
                        if (arg <= 0) throw new Exception("Logarithm argument must be positive.");
                        return Math.Log10(arg);
                    case "ln":
                        if (arg <= 0) throw new Exception("Natural logarithm argument must be positive.");
                        return Math.Log(arg);
                    case "abs": return Math.Abs(arg);
                    default:
                        throw new Exception("Syntax Error: Unknown function '" + name + "'.");
                }
            } else {
                throw new Exception("Syntax Error: Expected '(' after function name '" + name + "'.");
            }
        }

        throw new Exception("Syntax Error: Unexpected character '" + currentChar + "' or invalid token.");
    }
}
"@

# Helper DB read/write functions (JSON database flat-files)
function Get-Users {
    $dbPath = "$PSScriptRoot\db_users.json"
    if (Test-Path $dbPath) {
        $content = Get-Content $dbPath -Raw -Encoding utf8
        if ([string]::IsNullOrWhiteSpace($content)) { @() } else { $content | ConvertFrom-Json }
    } else {
        @()
    }
}

function Save-Users($users) {
    $dbPath = "$PSScriptRoot\db_users.json"
    $users | ConvertTo-Json -Depth 10 | Set-Content $dbPath -Encoding utf8
}

function Get-History {
    $dbPath = "$PSScriptRoot\db_history.json"
    if (Test-Path $dbPath) {
        $content = Get-Content $dbPath -Raw -Encoding utf8
        if ([string]::IsNullOrWhiteSpace($content)) { @() } else { $content | ConvertFrom-Json }
    } else {
        @()
    }
}

function Save-History($history) {
    $dbPath = "$PSScriptRoot\db_history.json"
    $history | ConvertTo-Json -Depth 10 | Set-Content $dbPath -Encoding utf8
}

# Cryptographic password hashing and token functions
function Hash-Password($password, $salt) {
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($password + $salt)
    $sha256 = [System.Security.Cryptography.SHA256]::Create()
    $hashBytes = $sha256.ComputeHash($bytes)
    [System.Convert]::ToBase64String($hashBytes)
}

function Generate-Salt {
    $bytes = New-Object Byte[] 16
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    $rng.GetBytes($bytes)
    [System.Convert]::ToBase64String($bytes)
}

function Generate-Token {
    $bytes = New-Object Byte[] 32
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    $rng.GetBytes($bytes)
    [System.Convert]::ToBase64String($bytes)
}

# Server Setup
$port = 5000
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$port/")

# Session database (in-memory session map: token -> userObj)
$activeSessions = @{}

# In-memory Rate Limiting table (IP -> datetime array)
$rateLimits = @{}
$maxRequestsPerMinute = 120

# Static files directory
$staticDir = [System.IO.Path]::GetFullPath("$PSScriptRoot\..\frontend")

Write-Host "Initialising Server..."
Write-Host "Static File Directory: $staticDir"

# Ensure the database files exist
if (-not (Test-Path "$PSScriptRoot\db_users.json")) { Save-Users @() }
if (-not (Test-Path "$PSScriptRoot\db_history.json")) { Save-History @() }

$listener.Start()
Write-Host "Server successfully launched at http://localhost:$port/"
Write-Host "Press Ctrl+C to terminate."

try {
    while ($listener.IsListening) {
        $context = $listener.GetContext()
        $request = $context.Request
        $response = $context.Response
        $response.KeepAlive = $false

        # CORS Headers - allows direct file access/fetch testing in multiple environments
        $response.Headers.Add("Access-Control-Allow-Origin", "*")
        $response.Headers.Add("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
        $response.Headers.Add("Access-Control-Allow-Headers", "Content-Type, Authorization")

        if ($request.HttpMethod -eq "OPTIONS") {
            $response.StatusCode = 200
            $response.Close()
            continue
        }

        # IP-Based Rate Limiting
        $clientIp = $request.RemoteEndPoint.Address.ToString()
        $now = [DateTime]::UtcNow
        if ($null -eq $rateLimits[$clientIp]) {
            $rateLimits[$clientIp] = @()
        }
        $oneMinuteAgo = $now.AddMinutes(-1)
        $rateLimits[$clientIp] = @($rateLimits[$clientIp] | Where-Object { $_ -gt $oneMinuteAgo })

        if ($rateLimits[$clientIp].Count -ge $maxRequestsPerMinute) {
            $response.StatusCode = 429
            $response.ContentType = "application/json"
            $errorObj = @{ success = $false; error = "Rate limit exceeded. Max 120 requests per minute." }
            $bytes = [System.Text.Encoding]::UTF8.GetBytes(($errorObj | ConvertTo-Json))
            $response.ContentLength64 = $bytes.Length
            $response.OutputStream.Write($bytes, 0, $bytes.Length)
            $response.Close()
            continue
        }
        $rateLimits[$clientIp] += $now

        # Route variables
        $url = $request.Url.LocalPath
        $method = $request.HttpMethod

        # REST Request handlers
        function Get-RequestBodyJson($req) {
            $reader = New-Object System.IO.StreamReader($req.InputStream)
            $body = $reader.ReadToEnd()
            if ($body) {
                return $body | ConvertFrom-Json
            }
            return $null
        }

        function Send-JsonResponse($res, $statusCode, $obj) {
            $res.StatusCode = $statusCode
            $res.ContentType = "application/json"
            $bytes = [System.Text.Encoding]::UTF8.GetBytes(($obj | ConvertTo-Json -Depth 10))
            $res.ContentLength64 = $bytes.Length
            $res.OutputStream.Write($bytes, 0, $bytes.Length)
            $res.Close()
        }

        function Get-AuthUser($req) {
            $authHeader = $req.Headers["Authorization"]
            if ($authHeader -and $authHeader.StartsWith("Bearer ")) {
                $token = $authHeader.Substring(7)
                if ($activeSessions.ContainsKey($token)) {
                    return $activeSessions[$token]
                }
            }
            return $null
        }

        # Serve static web frontend
        if ($url -eq "/" -or $url -eq "/index.html" -or $url.EndsWith(".css") -or $url.EndsWith(".js") -or $url.EndsWith(".png") -or $url.EndsWith(".ico")) {
            $filePath = $staticDir + $url
            if ($url -eq "/") { $filePath = "$staticDir\index.html" }
            # Strip query parameters/hashes if present
            if ($filePath.Contains("?")) { $filePath = $filePath.Split("?")[0] }

            if (Test-Path $filePath) {
                $ext = [System.IO.Path]::GetExtension($filePath)
                $contentType = "text/plain"
                if ($ext -eq ".html") { $contentType = "text/html; charset=utf-8" }
                elseif ($ext -eq ".css") { $contentType = "text/css; charset=utf-8" }
                elseif ($ext -eq ".js") { $contentType = "application/javascript; charset=utf-8" }
                elseif ($ext -eq ".png") { $contentType = "image/png" }

                $response.ContentType = $contentType
                $bytes = [System.IO.File]::ReadAllBytes($filePath)
                $response.ContentLength64 = $bytes.Length
                $response.OutputStream.Write($bytes, 0, $bytes.Length)
                $response.StatusCode = 200
                $response.Close()
            } else {
                Send-JsonResponse $response 404 @{ success = $false; error = "Static file not found: $url" }
            }
            continue
        }

        # API - User Registration
        if ($url -eq "/api/auth/register" -and $method -eq "POST") {
            try {
                $body = Get-RequestBodyJson $request
                $username = $body.username
                $password = $body.password

                if ($null -eq $username -or $null -eq $password -or [string]::IsNullOrWhiteSpace($username) -or [string]::IsNullOrWhiteSpace($password)) {
                    Send-JsonResponse $response 400 @{ success = $false; error = "Username and password are required." }
                    continue
                }

                $usernameClean = $username.Trim()
                if ($usernameClean.Length -lt 3 -or $password.Length -lt 5) {
                    Send-JsonResponse $response 400 @{ success = $false; error = "Username must be >= 3 chars, Password >= 5 chars." }
                    continue
                }

                $users = Get-Users
                $exists = $users | Where-Object { $_.username -ieq $usernameClean }
                if ($exists) {
                    Send-JsonResponse $response 400 @{ success = $false; error = "Username is already registered." }
                    continue
                }

                $salt = Generate-Salt
                $hash = Hash-Password $password $salt
                $userId = "u_" + [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()

                $newUser = @{
                    id = $userId
                    username = $usernameClean
                    passwordHash = $hash
                    salt = $salt
                    createdAt = [DateTime]::UtcNow.ToString("yyyy-MM-ddTHH:mm:ssZ")
                }
                $users += $newUser
                Save-Users $users

                Send-JsonResponse $response 201 @{ success = $true; message = "Registration successful." }
            } catch {
                Send-JsonResponse $response 500 @{ success = $false; error = $_.Exception.Message }
            }
            continue
        }

        # API - User Login
        if ($url -eq "/api/auth/login" -and $method -eq "POST") {
            try {
                $body = Get-RequestBodyJson $request
                $username = $body.username
                $password = $body.password

                if ($null -eq $username -or $null -eq $password) {
                    Send-JsonResponse $response 400 @{ success = $false; error = "Username and password are required." }
                    continue
                }

                $usernameClean = $username.Trim()
                $users = Get-Users
                $user = $users | Where-Object { $_.username -ieq $usernameClean }

                if ($null -eq $user) {
                    Send-JsonResponse $response 400 @{ success = $false; error = "Invalid username or password." }
                    continue
                }

                $hash = Hash-Password $password $user.salt
                if ($hash -ne $user.passwordHash) {
                    Send-JsonResponse $response 400 @{ success = $false; error = "Invalid username or password." }
                    continue
                }

                $token = Generate-Token
                # Save session maps
                $activeSessions[$token] = @{ id = $user.id; username = $user.username }

                Send-JsonResponse $response 200 @{ success = $true; token = $token; username = $user.username }
            } catch {
                Send-JsonResponse $response 500 @{ success = $false; error = $_.Exception.Message }
            }
            continue
        }

        # API - Evaluate Math Expression
        if ($url -eq "/api/calculations" -and $method -eq "POST") {
            try {
                $body = Get-RequestBodyJson $request
                $expression = $body.expression
                $isGraph = $body.isGraph -eq $true

                if ($null -eq $expression -or [string]::IsNullOrWhiteSpace($expression)) {
                    Send-JsonResponse $response 400 @{ success = $false; error = "Expression cannot be empty." }
                    continue
                }

                # Evaluate using our secure, sandbox C# MathParser class
                $parser = [MathParser]::new($expression)
                $resultVal = $parser.Parse()

                # Handle Special Math Results (Infinity, NaN)
                if ([double]::IsNaN($resultVal)) {
                    throw New-Object Exception "Result is undefined (NaN)."
                }
                if ([double]::IsInfinity($resultVal)) {
                    throw New-Object Exception "Result is infinite (cannot divide by zero)."
                }

                # High Precision Floating-Point Clean-Up (avoiding representation issues, e.g. 0.30000000000000004)
                # We round to 12 decimal places but trim trailing zeros.
                $roundedVal = [Math]::Round($resultVal, 12)
                $resultStr = $roundedVal.ToString([System.Globalization.CultureInfo]::InvariantCulture)

                # Persist calculation in history database if logged in
                $userSession = Get-AuthUser $request
                if ($null -ne $userSession) {
                    $history = Get-History
                    $newRecord = @{
                        id = "calc_" + [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() + "_" + (Get-Random)
                        userId = $userSession.id
                        expression = $expression
                        result = $resultStr
                        isGraph = $isGraph
                        createdAt = [DateTime]::UtcNow.ToString("yyyy-MM-ddTHH:mm:ssZ")
                    }
                    $history += $newRecord
                    Save-History $history
                }

                Send-JsonResponse $response 200 @{ success = $true; result = $resultStr }
            } catch {
                # Return standard 400 math/syntax error message
                $errMsg = $_.Exception.Message
                if ($_.Exception.InnerException) {
                    $errMsg = $_.Exception.InnerException.Message
                }
                Send-JsonResponse $response 400 @{ success = $false; error = $errMsg }
            }
            continue
        }

        # API - Retrieve User History
        if ($url -eq "/api/calculations/history" -and $method -eq "GET") {
            $userSession = Get-AuthUser $request
            if ($null -eq $userSession) {
                Send-JsonResponse $response 401 @{ success = $false; error = "Access Denied. Authorization required." }
                continue
            }

            $history = Get-History
            # Filter history records belonging to the current user
            $userHistory = $history | Where-Object { $_.userId -eq $userSession.id }
            if ($null -eq $userHistory) { $userHistory = @() }

            # Return in chronological order
            Send-JsonResponse $response 200 $userHistory
            continue
        }

        # API - Clear User History
        if ($url -eq "/api/calculations/history" -and $method -eq "DELETE") {
            $userSession = Get-AuthUser $request
            if ($null -eq $userSession) {
                Send-JsonResponse $response 401 @{ success = $false; error = "Access Denied. Authorization required." }
                continue
            }

            $history = Get-History
            $remaining = $history | Where-Object { $_.userId -ne $userSession.id }
            if ($null -eq $remaining) { $remaining = @() }
            Save-History $remaining

            Send-JsonResponse $response 200 @{ success = $true; message = "History successfully cleared." }
            continue
        }

        # Not Found Fallback
        Send-JsonResponse $response 404 @{ success = $false; error = "Endpoint not found: $url" }
    }
} finally {
    $listener.Stop()
    Write-Host "Server successfully shut down."
}
