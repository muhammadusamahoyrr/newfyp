# Offline text-to-speech with the Windows voice (System.Speech). Called by make-voice.mjs.
# Input: a JSON file with [{ "file": "...wav", "say": "..." }]
param([string]$List, [string]$Voice = "Microsoft David Desktop", [int]$Rate = 1)
Add-Type -AssemblyName System.Speech
$items = Get-Content -Raw -Encoding UTF8 $List | ConvertFrom-Json
foreach ($it in $items) {
  $s = New-Object System.Speech.Synthesis.SpeechSynthesizer
  $s.SelectVoice($Voice)
  $s.Rate = $Rate
  $fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(44100, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
  $s.SetOutputToWaveFile($it.file, $fmt)
  $s.Speak($it.say)
  $s.Dispose()
}
"ok"
