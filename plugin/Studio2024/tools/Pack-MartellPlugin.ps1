<#
  Creates the .sdlplugin package for Martell.TradosPlugin with RWS' own plug-in build
  libraries (NuGet package Sdl.Core.PluginFramework.Build). Called by the project file.

  This is what the package's MSBuild task does, with one difference: plug-in resources
  (names and icon) are compiled by MSBuild beforehand, because the RWS task requires
  ResGen.exe from the Windows SDK, which is often not installed.
#>
param(
  [Parameter(Mandatory = $true)] [string] $AssemblyPath,
  [Parameter(Mandatory = $true)] [string] $ProjectDir,
  [Parameter(Mandatory = $true)] [string] $ResourcesPath,
  [Parameter(Mandatory = $true)] [string] $BuildToolsDir,
  [Parameter(Mandatory = $true)] [string] $TradosDir,
  [Parameter(Mandatory = $true)] [string] $OutputPackage
)

$ErrorActionPreference = 'Stop'
if (-not $ProjectDir.EndsWith('\')) { $ProjectDir += '\' }

$searchDirs = @($BuildToolsDir, (Split-Path $AssemblyPath), $TradosDir)
[AppDomain]::CurrentDomain.add_AssemblyResolve({
    param($sender, $eventArgs)
    $name = ($eventArgs.Name -split ',')[0]
    foreach ($dir in $searchDirs) {
      $candidate = Join-Path $dir "$name.dll"
      if (Test-Path $candidate) { return [Reflection.Assembly]::LoadFrom($candidate) }
    }
    return $null
  })

$tasks = [Reflection.Assembly]::LoadFrom((Join-Path $BuildToolsDir 'Sdl.Core.PluginFramework.BuildTasks.dll'))
$messages = [System.Collections.Generic.List[object]]::new()
$onMessage = [EventHandler[Sdl.Core.PluginFramework.Build.MessageEventArgs]] { param($s, $e) $messages.Add($e) }

# 1. Plug-in manifest (<assembly>.plugin.xml), generated from the extension attributes.
$generator = New-Object Sdl.Core.PluginFramework.Build.ManifestGenerator
$generator.add_Message($onMessage)
[void]$generator.GenerateManifest($AssemblyPath, $ProjectDir, (Join-Path $ProjectDir 'PluginResources.resx'))
$manifest = @($generator.GeneratedFiles) | Where-Object { $_ -like '*.plugin.xml' } | Select-Object -First 1
# Resource compilation is done by MSBuild instead, so the generator's ResGen error is expected.
$errors = @($messages | Where-Object { "$($_.Level)" -eq 'Error' -and $_.Message -notmatch 'ResGen' })
if (-not $manifest -or $errors.Count -gt 0) {
  $details = ($messages | ForEach-Object { "[$($_.Level)] $($_.ErrorCode) $($_.Message)" }) -join [Environment]::NewLine
  throw "Plug-in manifest generation failed.$([Environment]::NewLine)$details"
}

# 2. Package: assembly, manifest, resources and the files listed in pluginpackage.manifest.xml.
$creatorType = $tasks.GetType('Sdl.Core.PluginFramework.Build.PluginPackageCreator', $true)
$creator = [Activator]::CreateInstance($creatorType, $true)
$messageEvent = $creatorType.GetEvent('Message')
if ($messageEvent) { $messageEvent.AddEventHandler($creator, $onMessage) }
$generated = [System.Collections.Generic.List[string]]::new()
$generated.Add($manifest)
$generated.Add($ResourcesPath)
$none = [System.Collections.Generic.List[string]]::new()
$create = $creatorType.GetMethod('CreatePluginPackage', [Reflection.BindingFlags]'Public,NonPublic,Instance')
# Plain .NET objects (not PowerShell wrappers) for reflection.
$arguments = [object[]]@($AssemblyPath, $ProjectDir, $generator.PluginAssemblyInfo, $none, $none, $generated)
for ($i = 0; $i -lt $arguments.Length; $i++) { if ($arguments[$i] -is [System.Management.Automation.PSObject]) { $arguments[$i] = $arguments[$i].psobject.BaseObject } }
$created = $create.Invoke($creator, $arguments)

$helper = $tasks.GetType('Sdl.Core.PluginFramework.Build.PluginPackageHelper', $true)
$packagePath = $helper.GetMethod('MakePackageFilePath', [Reflection.BindingFlags]'Public,NonPublic,Static').Invoke($null, @($AssemblyPath))
if (-not $created -or -not (Test-Path $packagePath)) {
  $details = ($messages | ForEach-Object { "[$($_.Level)] $($_.ErrorCode) $($_.Message)" }) -join [Environment]::NewLine
  throw "Plug-in package creation failed.$([Environment]::NewLine)$details"
}

Move-Item -Path $packagePath -Destination $OutputPackage -Force
Write-Host "Fidelis plug-in package: $OutputPackage"
