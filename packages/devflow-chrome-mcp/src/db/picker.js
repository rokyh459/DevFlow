import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

// Chrome's file input cannot supply the original path needed by node:sqlite.
// Keep the script constant and return only the selected path on stdout.
const windows = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$dialog = [System.Windows.Forms.OpenFileDialog]::new()
$owner = [System.Windows.Forms.Form]::new()
try {
  $owner.TopMost = $true
  $owner.ShowInTaskbar = $false
  $owner.Opacity = 0
  $owner.Show()
  $dialog.Title = 'Select SQLite file'
  $dialog.Filter = 'SQLite files|*.db;*.sqlite;*.sqlite3;*.db3;*.s3db|All files|*.*'
  if ($dialog.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) {
    [Console]::Write($dialog.FileName)
  }
} finally {
  $dialog.Dispose()
  $owner.Dispose()
}`

export async function pickSqliteFile(run = promisify(execFile), platform = process.platform) {
  const [command, args] = platform === 'win32'
    ? ['powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-Command', windows]]
    : platform === 'darwin'
      ? ['osascript', ['-e', 'try', '-e', 'POSIX path of (choose file with prompt "Select SQLite file")', '-e', 'on error number -128', '-e', 'return ""', '-e', 'end try']]
      : ['zenity', ['--file-selection', '--title=Select SQLite file', '--file-filter=SQLite files | *.db *.sqlite *.sqlite3 *.db3 *.s3db', '--file-filter=All files | *']]
  try {
    const { stdout } = await run(command, args, { windowsHide: true, encoding: 'utf8', timeout: 120000 })
    return { path: stdout.replace(/\r?\n$/, '') || null }
  } catch (error) {
    if (command === 'zenity' && error.code === 1 && !error.stderr) return { path: null }
    if (error.killed) throw new Error('File selection timed out. Select the file again.')
    throw new Error(command === 'zenity' ? 'Could not open the file picker. Check that Zenity is installed.' : 'Could not open the system file picker. Restart the DevFlow helper and try again.')
  }
}
