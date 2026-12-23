export const DEFAULT_MODEL = import.meta.env.VITE_GEMINI_MODEL || 'gemini-3.6-flash';
export const MAX_CODE_CHARS = 50000;
export const SESSION_API_KEY_STORAGE = 'cs_byok_api_key';
export const LEGACY_API_KEY_STORAGE = 'google-genai-api-key';
export const TRIAL_USED_STORAGE = 'cs_trial_used';
export const THEME_STORAGE = 'cs_theme';

export const LANGUAGE_OPTIONS = [
  { value: 'javascript', label: 'JavaScript' },
  { value: 'typescript', label: 'TypeScript' },
  { value: 'python', label: 'Python' },
  { value: 'java', label: 'Java' },
  { value: 'csharp', label: 'C#' },
  { value: 'cpp', label: 'C++' },
  { value: 'c', label: 'C' },
  { value: 'go', label: 'Go' },
  { value: 'rust', label: 'Rust' },
  { value: 'php', label: 'PHP' },
  { value: 'ruby', label: 'Ruby' },
  { value: 'swift', label: 'Swift' },
  { value: 'kotlin', label: 'Kotlin' },
  { value: 'dart', label: 'Dart' },
  { value: 'scala', label: 'Scala' },
  { value: 'perl', label: 'Perl' },
  { value: 'haskell', label: 'Haskell' },
  { value: 'elixir', label: 'Elixir' },
  { value: 'r', label: 'R' },
  { value: 'matlab', label: 'MATLAB' },
  { value: 'bash', label: 'Bash' }
];

export const getMonacoLanguage = (languageValue) => {
  const languageMap = {
    c: 'cpp',
    bash: 'shell'
  };
  return languageMap[languageValue] || languageValue || 'javascript';
};

export const detectSyntaxErrors = (code, language) => {
  if (!code || code.length > MAX_CODE_CHARS) return [];

  const errors = [];
  const patterns = {
    javascript: [
      { pattern: /\bif\s*\([^)\n]*$/gm, message: 'Missing closing parenthesis in if statement' },
      { pattern: /\bfor\s*\([^)\n]*$/gm, message: 'Missing closing parenthesis in for loop' },
      { pattern: /\bwhile\s*\([^)\n]*$/gm, message: 'Missing closing parenthesis in while loop' },
      { pattern: /\bfunction\s+\w*\s*\([^)\n]*$/gm, message: 'Missing closing parenthesis in function declaration' }
    ],
    typescript: [
      { pattern: /\bif\s*\([^)\n]*$/gm, message: 'Missing closing parenthesis in if statement' },
      { pattern: /\bfor\s*\([^)\n]*$/gm, message: 'Missing closing parenthesis in for loop' },
      { pattern: /\bwhile\s*\([^)\n]*$/gm, message: 'Missing closing parenthesis in while loop' },
      { pattern: /\bfunction\s+\w*\s*\([^)\n]*$/gm, message: 'Missing closing parenthesis in function declaration' }
    ],
    python: [
      { pattern: /\bdef\s+\w+\s*\([^)\n]*$/gm, message: 'Missing closing parenthesis in function definition' }
    ],
    java: [
      { pattern: /\bif\s*\([^)\n]*$/gm, message: 'Missing closing parenthesis in if statement' },
      { pattern: /\bfor\s*\([^)\n]*$/gm, message: 'Missing closing parenthesis in for loop' }
    ]
  };

  const langPatterns = patterns[language] || [];
  for (const { pattern, message } of langPatterns) {
    let match;
    while ((match = pattern.exec(code)) !== null) {
      const line = code.slice(0, match.index).split('\n').length;
      errors.push({ line, message, severity: 'error' });
    }
  }
  return errors;
};

export const buildReviewPrompt = (code, language, syntaxErrors = []) => `You are Code Sensei, an expert-level software developer and coding mentor, skilled in writing efficient, clean, and advanced code.
I'm sharing a piece of code written in ${language}.
Your job is to deeply review this code and provide the following:

1. A quality rating: **Better**, **Good**, **Normal**, or **Bad**.
2. Detailed suggestions for improvement, including best practices and advanced alternatives.
3. A clear explanation of what the code does, step by step.
4. A list of any potential bugs, security issues, or logical errors, if found.
5. Identification of syntax errors or runtime errors, if present.
6. Solutions and recommendations on how to fix each identified issue.
7. For each error, specify the exact line number where it occurs.

${syntaxErrors.length > 0 ? `The following syntax errors were detected statically:\n${syntaxErrors.map((err, idx) => `${idx + 1}. Line ${err.line}: ${err.message}`).join('\n')}` : ''}

Analyze it like a senior developer reviewing a pull request. Be specific about line numbers when identifying issues.

Code:
\`\`\`${language}
${code}
\`\`\`
`;

export const buildFixPrompt = (code, language, syntaxErrors = []) => `You are Code Sensei, an expert-level software developer and coding mentor.
I'm sharing a piece of code written in ${language} that needs to be fixed and improved.

Please provide a corrected version of this code that:
1. Fixes all syntax errors
2. Addresses logical and security issues
3. Improves code quality and follows best practices
4. Maintains the original functionality

${syntaxErrors.length > 0 ? `Detected syntax errors:\n${syntaxErrors.map((err, idx) => `${idx + 1}. Line ${err.line}: ${err.message}`).join('\n')}` : ''}

Return ONLY the corrected code without any additional explanations or markdown formatting. Do NOT wrap the code in code blocks.

Original Code:
${code}
`;

export const stripMarkdownFences = (text = '') =>
  text.replace(/^```[\w+-]*\r?\n?/, '').replace(/\r?\n?```\s*$/, '').trimEnd();

// Recursively extract plain text from a react-markdown HAST node (works with rehype-highlight spans)
export const extractNodeText = (node) => {
  if (!node) return '';
  if (typeof node.value === 'string') return node.value;
  if (Array.isArray(node.children)) {
    return node.children.map(extractNodeText).join('');
  }
  return '';
};
