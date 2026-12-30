# Makes a real ODP with Microsoft PowerPoint, and a PDF of it to compare with. All words are made up.
# Already run; the results are in tests/samples/office. Run with: powershell -File tests/make-powerpoint-samples.ps1
$here = Split-Path -Parent $MyInvocation.MyCommand.Path; $out = Join-Path $here 'samples\office'; $png = Join-Path $here 'samples\small.png'
$app = New-Object -ComObject PowerPoint.Application; $deck = $null
function U([string]$s) { [regex]::Replace($s, '\\u([0-9a-f]{4})', { param($m) [string][char][Convert]::ToInt32($m.Groups[1].Value, 16) }) }
try {
  $deck = $app.Presentations.Add(0)
  $s = $deck.Slides.Add(1, 1); $s.Shapes.Item(1).TextFrame.TextRange.Text = 'Plans for spring'; $s.Shapes.Item(2).TextFrame.TextRange.Text = 'A short made-up talk'
  $s = $deck.Slides.Add(2, 2); $s.Shapes.Item(1).TextFrame.TextRange.Text = 'What we will do'; $t = $s.Shapes.Item(2).TextFrame.TextRange; $t.Text = "Plant the beds`rOrder the seeds`rFrom two shops`rWater every day"; $t.Paragraphs(3).IndentLevel = 2; $t.Paragraphs(1).Font.Bold = 1; $t.Paragraphs(4).Font.Color.RGB = 0x2020C0
  $s = $deck.Slides.Add(3, 12); $s.FollowMasterBackground = 0; $s.Background.Fill.Solid(); $s.Background.Fill.ForeColor.RGB = 0xF5E6D8
  $r = $s.Shapes.AddShape(1, 60, 60, 200, 90); $r.Fill.ForeColor.RGB = 0x3C8C28; $r.TextFrame.TextRange.Text = 'A green box'
  $r = $s.Shapes.AddShape(9, 300, 60, 200, 90); $r.Fill.ForeColor.RGB = 0x2020C0; $r.TextFrame.TextRange.Text = 'An oval'; $r = $s.Shapes.AddShape(5, 540, 60, 200, 90); $r.TextFrame.TextRange.Text = 'Round corners'
  $r = $s.Shapes.AddShape(33, 60, 190, 160, 80); $r = $s.Shapes.AddLine(260, 190, 460, 270); $r.Line.EndArrowheadStyle = 2; $r.Line.Weight = 3; $s.Shapes.AddPicture($png, 0, -1, 540, 180, 180, 120) | Out-Null
  $r = $s.Shapes.AddPicture($png, 0, -1, 760, 180, 120, 80); $r.Rotation = 30; $b = $s.Shapes.AddTextbox(1, 60, 320, 500, 60); $b.TextFrame.TextRange.Text = (U 'Loose words with \u00e9 and \u0141, \u041f\u0440\u0438\u0432\u0435\u0442'); $b.TextFrame.TextRange.Font.Size = 24
  $b = $s.Shapes.AddTextbox(1, 60, 390, 500, 60); $b.TextFrame.TextRange.Text = (U '\u0645\u062d\u062a\u0631\u0645 \u0639\u0644\u06cc\u060c \u062e\u0648\u0634 \u0622\u0645\u062f\u06cc\u062f\u06d4'); $b.TextFrame.TextRange.ParagraphFormat.TextDirection = 2; $b.TextFrame.TextRange.ParagraphFormat.Alignment = 3; $b.TextFrame.TextRange.Font.Size = 28
  $s = $deck.Slides.Add(4, 11); $s.Shapes.Item(1).TextFrame.TextRange.Text = 'A table'; $g = $s.Shapes.AddTable(3, 3, 80, 160, 700, 150).Table; $n = 0
  foreach ($w in 'Item', 'Count', 'Price', 'Apples', '12', '3.40', 'Pears', '7', '2.10') { $g.Cell([math]::Floor($n / 3) + 1, $n % 3 + 1).Shape.TextFrame.TextRange.Text = $w; $n++ }
  $deck.RemovePersonalInformation = -1; $deck.RemoveDocumentInformation(99)
  $deck.SaveAs((Join-Path $out 'slides.odp'), 35); $deck.SaveAs((Join-Path $out 'slides.pdf'), 32)
} finally { if ($deck) { $deck.Saved = -1; $deck.Close() }; $app.Quit() }
Get-ChildItem $out | Select-Object Name, Length
