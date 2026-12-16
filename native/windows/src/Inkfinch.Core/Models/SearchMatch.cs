namespace Inkfinch.Core.Models;

public sealed record SearchMatch(int Line, int Column, int Length, int Offset);
