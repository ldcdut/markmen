import Foundation

public enum MarkdownAnalysis {
    public static func outline(in source: String) -> [OutlineItem] {
        let lines = normalizeNewlines(source).components(separatedBy: "\n")
        var items: [OutlineItem] = []
        var headingIndex = 0
        var fenceChar: Character?
        var fenceLength = 0

        for (index, line) in lines.enumerated() {
            if let activeFence = fenceChar {
                if let closing = fenceClosing(line), closing.character == activeFence,
                   closing.length >= fenceLength {
                    fenceChar = nil
                    fenceLength = 0
                }
                continue
            }

            if let opening = fenceOpening(line) {
                fenceChar = opening.character
                fenceLength = opening.length
                continue
            }

            guard let heading = headingMatch(line) else { continue }
            let cleaned = heading.text.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !cleaned.isEmpty else { continue }
            let displayText = cleaned.filter { !"*_~`[]".contains($0) }
            items.append(
                OutlineItem(
                    line: index + 1,
                    headingIndex: headingIndex,
                    level: heading.level,
                    text: displayText
                )
            )
            headingIndex += 1
        }
        return items
    }

    public static func search(in source: String, query: String) -> [SearchMatch] {
        guard !query.isEmpty else { return [] }
        let lines = normalizeNewlines(source).components(separatedBy: "\n")
        var result: [SearchMatch] = []
        var lineOffset = 0

        for (lineIndex, line) in lines.enumerated() {
            let nsLine = line as NSString
            var searchRange = NSRange(location: 0, length: nsLine.length)
            while searchRange.length > 0 {
                let found = nsLine.range(
                    of: query,
                    options: [.caseInsensitive],
                    range: searchRange
                )
                if found.location == NSNotFound { break }
                result.append(
                    SearchMatch(
                        line: lineIndex + 1,
                        column: found.location + 1,
                        length: found.length,
                        offset: lineOffset + found.location,
                        lineText: line
                    )
                )
                let next = found.location + max(found.length, 1)
                if next >= nsLine.length { break }
                searchRange = NSRange(location: next, length: nsLine.length - next)
            }
            lineOffset += nsLine.length + 1
        }
        return result
    }

    public static func wordCount(_ markdown: String) -> Int {
        var text = markdown
        text = replace(#"(?s)```[\s\S]*?```"#, in: text, with: " ")
        text = replace(#"`[^`]+`"#, in: text, with: " ")
        text = replace(#"!\[[^\]]*]\([^)]*\)"#, in: text, with: " ")
        text = replace(#"\[([^\]]+)]\([^)]*\)"#, in: text, with: "$1")
        text = replace(#"[#>*_~\-|]"#, in: text, with: " ")
        text = text.trimmingCharacters(in: .whitespacesAndNewlines)

        let nsText = text as NSString
        let chineseRange = NSRange(location: 0, length: nsText.length)
        let chinese = regexMatches(#"[\u3400-\u9fff]"#, in: nsText, range: chineseRange).count
        let latinText = regexReplace(#"[\u3400-\u9fff]"#, in: nsText, range: chineseRange, template: " ")
        let latinRange = NSRange(location: 0, length: (latinText as NSString).length)
        let latin = regexMatches(
            #"[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*"#,
            in: latinText as NSString,
            range: latinRange
        ).count
        return chinese + latin
    }

    public static func readingMinutes(for words: Int) -> Int {
        max(1, Int(ceil(Double(words) / 250.0)))
    }

    private static func normalizeNewlines(_ source: String) -> String {
        source
            .replacingOccurrences(of: "\r\n", with: "\n")
            .replacingOccurrences(of: "\r", with: "\n")
    }

    private static func fenceOpening(_ line: String) -> (character: Character, length: Int)? {
        let trimmed = line.drop(while: { $0 == " " || $0 == "\t" })
        guard let first = trimmed.first, first == "`" || first == "~" else { return nil }
        let length = trimmed.prefix(while: { $0 == first }).count
        guard length >= 3 else { return nil }
        return (first, length)
    }

    private static func fenceClosing(_ line: String) -> (character: Character, length: Int)? {
        guard let opening = fenceOpening(line) else { return nil }
        let trimmed = line.drop(while: { $0 == " " || $0 == "\t" })
        let remainder = trimmed.dropFirst(opening.length)
        guard remainder.allSatisfy(\.isWhitespace) else { return nil }
        return opening
    }

    private static func headingMatch(
        _ line: String
    ) -> (level: Int, text: String)? {
        var index = line.startIndex
        var level = 0
        while index < line.endIndex, line[index] == "#", level < 7 {
            level += 1
            index = line.index(after: index)
        }
        guard (1...6).contains(level), index < line.endIndex else { return nil }
        guard line[index] == " " || line[index] == "\t" else { return nil }
        while index < line.endIndex, line[index] == " " || line[index] == "\t" {
            index = line.index(after: index)
        }
        var text = String(line[index...])
        text = text.replacingOccurrences(
            of: #"[ \t]+#+[ \t]*$"#,
            with: "",
            options: .regularExpression
        )
        text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        return text.isEmpty ? nil : (level, text)
    }

    private static func replace(_ pattern: String, in value: String, with template: String) -> String {
        guard let regex = try? NSRegularExpression(pattern: pattern) else { return value }
        let range = NSRange(location: 0, length: (value as NSString).length)
        return regex.stringByReplacingMatches(in: value, range: range, withTemplate: template)
    }

    private static func regexMatches(
        _ pattern: String,
        in value: NSString,
        range: NSRange
    ) -> [NSTextCheckingResult] {
        guard let regex = try? NSRegularExpression(pattern: pattern) else { return [] }
        return regex.matches(in: value as String, range: range)
    }

    private static func regexReplace(
        _ pattern: String,
        in value: NSString,
        range: NSRange,
        template: String
    ) -> String {
        guard let regex = try? NSRegularExpression(pattern: pattern) else { return value as String }
        return regex.stringByReplacingMatches(
            in: value as String,
            range: range,
            withTemplate: template
        )
    }
}
