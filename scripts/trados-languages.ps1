# Exports the languages Trados Studio 2024 knows (Sdl.Core.Globalization LanguageRegistryApi, read-only) to
# src/data/tradosLanguages.json: the language list of QA Configuration and the language compatibility matrix.
#   npm run languages:export
param([string]$Studio = "${env:ProgramFiles(x86)}\Trados\Trados Studio\Studio18")
$ErrorActionPreference = 'Stop'
if (-not (Test-Path (Join-Path $Studio 'Sdl.Core.Globalization.dll'))) { throw "Trados Studio 2024 not found in $Studio" }
[AppDomain]::CurrentDomain.add_AssemblyResolve({
  param($sender, $e)
  $name = (New-Object Reflection.AssemblyName($e.Name)).Name
  if (-not $name) { return $null }
  $path = Join-Path $Studio ($name + '.dll')
  if (Test-Path $path) { return [Reflection.Assembly]::LoadFrom($path) }
  return $null
})
[void][Reflection.Assembly]::LoadFrom((Join-Path $Studio 'Sdl.Core.Globalization.dll'))
$registry = [Sdl.Core.Globalization.LanguageRegistry.LanguageRegistryApi]::Instance
$languages = @($registry.GetAllLanguages())
$rows = foreach ($l in $languages) {
  if (-not $l.LanguageCode) { continue }
  [ordered]@{
    code = $l.LanguageCode
    name = $l.EnglishName
    neutral = [bool]$l.IsNeutral
    deprecated = [bool]$l.IsDeprecated
    direction = $l.Direction
    script = $l.Script
    wordSpaces = [bool]$l.UseBlankAsWordSeparator
    aliases = @($l.Aliases | Where-Object { $_ } | ForEach-Object { "$_" })
  }
}
$sorted = @($rows | Sort-Object { $_.code })
$out = Join-Path $PSScriptRoot '..\src\data\tradosLanguages.json'
$json = ConvertTo-Json -InputObject $sorted -Depth 4 -Compress
[IO.File]::WriteAllText([IO.Path]::GetFullPath($out), $json, (New-Object Text.UTF8Encoding($false)))
"$($sorted.Count) languages ($(@($sorted | Where-Object { -not $_.neutral }).Count) specific) written to $out"
