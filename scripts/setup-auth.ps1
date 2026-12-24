param([switch]$CheckLayout)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
$envFile = Join-Path (Split-Path -Parent $PSScriptRoot) '.env'
$callback = 'http://localhost:3000/auth/google/callback'

function Save-StayoSettings($path, $values) {
    $content = [IO.File]::ReadAllText($path)
    foreach ($key in $values.Keys) {
        $pattern = '(?m)^' + $key + '=([^\r\n]*)'
        $entries = [regex]::Matches($content, $pattern)
        if ($entries.Count -ne 1) { throw "Check the $key line in .env." }
        $old = $entries[0].Groups[1].Value
        if ($old -and $old -cne $values[$key]) { throw "$key is already set. Existing settings were kept." }
        $content = [regex]::Replace($content, $pattern, ($key + '=' + $values[$key]))
    }
    $temp = $path + '.' + [guid]::NewGuid().ToString('N')
    try {
        [IO.File]::WriteAllText($temp, $content, [Text.UTF8Encoding]::new($false))
        [IO.File]::Replace($temp, $path, [NullString]::Value)
    } finally {
        if ([IO.File]::Exists($temp)) { [IO.File]::Delete($temp) }
    }
}

function Read-StayoClient($path) {
    try { $web = ([IO.File]::ReadAllText($path) | ConvertFrom-Json).web }
    catch { throw 'Choose the JSON downloaded from Google Cloud.' }
    if ($web.client_id -cnotmatch '^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com\z' -or
        $web.client_secret -cnotmatch '^[A-Za-z0-9_-]+\z' -or
        $web.client_id -isnot [string] -or $web.client_secret -isnot [string]) {
        throw 'Choose the JSON for a Web application OAuth client.'
    }
    if ($web.redirect_uris -cnotcontains $callback) { throw 'Add the callback shown here in Google Cloud and download the JSON again.' }
    return @{ GOOGLE_CLIENT_ID = $web.client_id; GOOGLE_CLIENT_SECRET = $web.client_secret; GOOGLE_CALLBACK_URL = $callback }
}

$form = New-Object System.Windows.Forms.Form
$form.Text = 'Stayo | Local sign-in setup'
$form.ClientSize = [Drawing.Size]::new(540, 455)
$form.Font = [Drawing.Font]::new('Segoe UI', 10)
$form.StartPosition = 'CenterScreen'
$form.FormBorderStyle = 'FixedDialog'
$form.MaximizeBox = $false
function Add-StayoControl($type, $text, $x, $y, $w, $h) {
    $control = New-Object "System.Windows.Forms.$type"
    $control.SetBounds($x, $y, $w, $h)
    $control.Text = $text
    $form.Controls.Add($control)
    return $control
}
$null = Add-StayoControl Label 'Set up either service or both. Values are saved in the project .env.' 20 15 505 25
$cloud = Add-StayoControl LinkLabel '1. Open Google Cloud to create a Web application client' 20 53 500 25
$cloud.Add_Click({ Start-Process 'https://console.cloud.google.com/auth/clients' })
$null = Add-StayoControl Label 'Authorized redirect URI' 20 80 500 23
$uri = Add-StayoControl TextBox $callback 20 105 500 28
$uri.ReadOnly = $true
$pick = Add-StayoControl Button 'Choose client JSON' 20 142 164 34
$filename = Add-StayoControl Label 'No file selected' 195 148 325 26
$dialog = New-Object System.Windows.Forms.OpenFileDialog
$dialog.Filter = 'Google OAuth client (*.json)|*.json'
$pick.Add_Click({
    if ($dialog.ShowDialog($form) -eq 'OK') {
        $filename.Tag = $dialog.FileName
        $filename.Text = [IO.Path]::GetFileName($dialog.FileName)
    }
})
$gmail = Add-StayoControl LinkLabel '2. Create an App Password for Stayo in Google Account' 20 199 500 25
$gmail.Add_Click({ Start-Process 'https://myaccount.google.com/apppasswords' })
$null = Add-StayoControl Label 'Gmail address' 20 236 175 25
$address = Add-StayoControl TextBox '' 200 233 320 28
$null = Add-StayoControl Label 'App Password' 20 279 175 25
$pass = Add-StayoControl TextBox '' 200 276 320 28
$pass.UseSystemPasswordChar = $true
$null = Add-StayoControl Label 'Use the 16-character App Password only. Keep your regular password private.' 20 314 500 46
$status = Add-StayoControl Label '' 20 357 500 47
$save = Add-StayoControl Button 'Save to Stayo' 333 405 187 34
$cancel = Add-StayoControl Button 'Close' 218 405 105 34
$cancel.Add_Click({ $form.Close() })
$save.Add_Click({
    try {
        $values = @{}
        if ($filename.Tag) { $values = Read-StayoClient $filename.Tag }
        if ($address.Text -or $pass.Text) {
            $email = $address.Text.Trim()
            $password = $pass.Text -replace '\s',''
            if ($email -notmatch '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\z' -or $password -cnotmatch '^[a-z]{16}\z') {
                throw 'Enter the sender address and the 16-letter Google App Password.'
            }
            $values.SMTP_USER = $email
            $values.SMTP_PASS = $password
            $values.SMTP_HOST = 'smtp.gmail.com'
            $values.SMTP_PORT = '587'
        }
        if (!$values.Count) { throw 'Select a Google client file or enter the Gmail details.' }
        Save-StayoSettings $envFile $values
        $pass.Clear()
        $address.Clear()
        $filename.Tag = $null
        $filename.Text = 'No file selected'
        $status.Text = 'Saved locally. Restart Stayo and run npm run check-auth to verify.'
    } catch {
        if ($_.Exception -is [Management.Automation.RuntimeException]) { $status.Text = $_.Exception.Message }
        else { $status.Text = 'Could not save settings. Check the local .env and file permissions.' }
    }
})
if (!$CheckLayout) { $null = $form.ShowDialog() }
$dialog.Dispose()
$form.Dispose()
