# Makes real RTF and ODT files with Microsoft Word, and a PDF of each to compare with. All words are made up.
# Already run; the results are in tests/samples/office. Needs Word on Windows: powershell -File tests/make-word-samples.ps1
$here = Split-Path -Parent $MyInvocation.MyCommand.Path; $out = Join-Path $here 'samples\office'; New-Item -ItemType Directory -Force $out | Out-Null
$png = Join-Path $here 'samples\small.png'
$word = New-Object -ComObject Word.Application; $word.Visible = $false; $word.DisplayAlerts = 0
function U([string]$s) { [regex]::Replace($s, '\\u([0-9a-f]{4})', { param($m) [string][char][Convert]::ToInt32($m.Groups[1].Value, 16) }) }
try {
  $doc = $word.Documents.Add(); $sel = $word.Selection
  $doc.PageSetup.PaperSize = 7; $doc.PageSetup.TopMargin = 72; $doc.PageSetup.BottomMargin = 72; $doc.PageSetup.LeftMargin = 90; $doc.PageSetup.RightMargin = 60
  $sel.Style = -2; $sel.TypeText('Quarterly report'); $sel.TypeParagraph()
  $sel.Style = -1; $sel.TypeText('Plain words, then '); $sel.Font.Bold = 1; $sel.TypeText('bold'); $sel.Font.Bold = 0; $sel.TypeText(', '); $sel.Font.Italic = 1; $sel.TypeText('italic'); $sel.Font.Italic = 0; $sel.TypeText(', '); $sel.Font.Underline = 1; $sel.TypeText('underlined'); $sel.Font.Underline = 0; $sel.TypeText(', '); $sel.Font.StrikeThrough = 1; $sel.TypeText('struck out'); $sel.Font.StrikeThrough = 0; $sel.TypeText(', '); $sel.Font.Color = 0x2020C0; $sel.TypeText('red words'); $sel.Font.Color = -16777216; $sel.TypeText(' and '); $sel.Font.Size = 20; $sel.TypeText('large ones'); $sel.Font.Size = 11; $sel.TypeText('. H'); $sel.Font.Subscript = 1; $sel.TypeText('2'); $sel.Font.Subscript = 0; $sel.TypeText('O and x'); $sel.Font.Superscript = 1; $sel.TypeText('3'); $sel.Font.Superscript = 0; $sel.TypeText((U ' in caf\u00e9, na\u00efve, \u0141\u00f3d\u017a, \u03b1\u03b2\u03b3, \u041f\u0440\u0438\u0432\u0435\u0442.')); $sel.TypeParagraph()
  $sel.Style = -3; $sel.TypeText('Where things sit'); $sel.TypeParagraph(); $sel.Style = -1
  $sel.ParagraphFormat.Alignment = 1; $sel.TypeText('This line is centred.'); $sel.TypeParagraph(); $sel.ParagraphFormat.Alignment = 2; $sel.TypeText('This line sits on the right.'); $sel.TypeParagraph(); $sel.ParagraphFormat.Alignment = 3; $sel.TypeText('This paragraph is spread to both edges. ' * 6); $sel.TypeParagraph(); $sel.ParagraphFormat.Alignment = 0
  $sel.TypeText('Visit '); $doc.Hyperlinks.Add($sel.Range, 'https://example.com/report?a=1', '', '', 'our report page') | Out-Null; $sel.EndKey(6) | Out-Null; $sel.TypeText(' for more.'); $note = $doc.Footnotes.Add($sel.Range); $note.Range.Text = 'The words of the footnote.'; $sel.EndKey(6) | Out-Null; $sel.TypeParagraph()
  $sel.Range.ListFormat.ApplyBulletDefault(); $sel.TypeText('First bullet'); $sel.TypeParagraph(); $sel.TypeText('Second bullet'); $sel.TypeParagraph(); $sel.Range.ListFormat.ListIndent(); $sel.TypeText('A bullet below it'); $sel.TypeParagraph(); $sel.Range.ListFormat.RemoveNumbers(); $sel.Style = -1
  $sel.Range.ListFormat.ApplyNumberDefault(); $sel.TypeText('First step'); $sel.TypeParagraph(); $sel.TypeText('Second step'); $sel.TypeParagraph(); $sel.TypeText('Third step'); $sel.TypeParagraph(); $sel.Range.ListFormat.RemoveNumbers(); $sel.Style = -1
  $t = $doc.Tables.Add($sel.Range, 4, 3); $t.Borders.Enable = 1; $n = 0
  foreach ($w in 'Item', 'Count', 'Price', 'Apples', '12', '3.40', 'Pears', '7', '2.10', 'Total', '', '5.50') { $t.Cell([math]::Floor($n / 3) + 1, $n % 3 + 1).Range.Text = $w; $n++ }
  $t.Rows.Item(1).Shading.BackgroundPatternColor = 0xE6D5C8; $t.Rows.Item(1).Range.Font.Bold = 1; $t.Cell(4, 1).Merge($t.Cell(4, 2)); $t.Cell(2, 3).Merge($t.Cell(3, 3)); $sel.EndKey(6) | Out-Null
  $sel.TypeParagraph(); $sel.TypeText('A picture: '); $pic = $doc.InlineShapes.AddPicture($png, $false, $true, $sel.Range); $pic.LockAspectRatio = -1; $pic.Width = 120; $sel.EndKey(6) | Out-Null; $sel.TypeParagraph()
  $sel.InsertBreak(7); $sel.Style = -3; $sel.TypeText('Second page'); $sel.TypeParagraph(); $sel.Style = -1
  $sel.RtlPara(); $sel.TypeText((U '\u0645\u062d\u062a\u0631\u0645 \u0639\u0644\u06cc\u060c \u0622\u067e \u06a9\u06cc \u062f\u0631\u062e\u0648\u0627\u0633\u062a (\u0646\u0645\u0628\u0631 12) \u0645\u0646\u0638\u0648\u0631 \u06c1\u0648 \u06af\u0626\u06cc \u06c1\u06d2\u06d4')); $sel.TypeParagraph(); $sel.LtrPara(); $sel.TypeText('Back to English on the last line.')
  $doc.Sections.Item(1).Headers.Item(1).Range.Text = 'Header words'; $doc.Sections.Item(1).Footers.Item(1).PageNumbers.Add(1) | Out-Null
  $doc.RemovePersonalInformation = $true; $doc.RemoveDocumentInformation(99)
  foreach ($f in @('word.docx', 16), @('word.rtf', 6), @('word.odt', 23), @('word.pdf', 17)) { $doc.SaveAs2([ref][string](Join-Path $out $f[0]), [ref][int]$f[1]) }
  $doc.Close([ref]0)
} finally { $word.Quit([ref]0) }
Get-ChildItem $out | Select-Object Name, Length
