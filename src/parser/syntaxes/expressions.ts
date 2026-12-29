import { AiScriptSyntaxError, AiScriptUnexpectedEOFError } from '../../error.js';
import { NODE, unexpectedTokenError } from '../utils.js';
import { TokenStream } from '../streams/token-stream.js';
import { isKeywordTokenKind, keywordTokenKindToString, TokenKind } from '../token.js';
import { parseBlock, parseLabel, parseOptionalSeparator, parseParams } from './common.js';
import { parseBlockOrStatement } from './statements.js';
import { parseType, parseTypeParams } from './types.js';

import type * as Ast from '../../node.js';
import type { ITokenStream } from '../streams/token-stream.js';

export function parseExpr(s: ITokenStream, isStatic: boolean): Ast.Expression {
	if (isStatic) {
		return parseAtom(s, true);
	} else {
		return parsePratt(s, 0);
	}
}

// NOTE: infix(中置演算子)ではlbpを大きくすると右結合、rbpを大きくすると左結合の演算子になります。
// この値は演算子が左と右に対してどのくらい結合力があるかを表わしています。詳細はpratt parsingの説明ページを参照してください。

const operators: OpInfo[] = [
	{ opKind: 'postfix', kind: TokenKind.OpenParen, bp: 20 },
	{ opKind: 'postfix', kind: TokenKind.OpenBracket, bp: 20 },

	{ opKind: 'infix', kind: TokenKind.Dot, lbp: 18, rbp: 19 },

	{ opKind: 'infix', kind: TokenKind.Hat, lbp: 17, rbp: 16 },

	{ opKind: 'prefix', kind: TokenKind.Plus, bp: 14 },
	{ opKind: 'prefix', kind: TokenKind.Minus, bp: 14 },
	{ opKind: 'prefix', kind: TokenKind.Not, bp: 14 },

	{ opKind: 'infix', kind: TokenKind.Asterisk, lbp: 12, rbp: 13 },
	{ opKind: 'infix', kind: TokenKind.Slash, lbp: 12, rbp: 13 },
	{ opKind: 'infix', kind: TokenKind.Percent, lbp: 12, rbp: 13 },

	{ opKind: 'infix', kind: TokenKind.Plus, lbp: 10, rbp: 11 },
	{ opKind: 'infix', kind: TokenKind.Minus, lbp: 10, rbp: 11 },

	{ opKind: 'infix', kind: TokenKind.Lt, lbp: 8, rbp: 9 },
	{ opKind: 'infix', kind: TokenKind.LtEq, lbp: 8, rbp: 9 },
	{ opKind: 'infix', kind: TokenKind.Gt, lbp: 8, rbp: 9 },
	{ opKind: 'infix', kind: TokenKind.GtEq, lbp: 8, rbp: 9 },

	{ opKind: 'infix', kind: TokenKind.Eq2, lbp: 6, rbp: 7 },
	{ opKind: 'infix', kind: TokenKind.NotEq, lbp: 6, rbp: 7 },

	{ opKind: 'infix', kind: TokenKind.And2, lbp: 4, rbp: 5 },

	{ opKind: 'infix', kind: TokenKind.Or2, lbp: 2, rbp: 3 },
];

function parsePrefix(s: ITokenStream, minBp: number): Ast.Expression {
	const startPos = s.getPos();
	const op = s.getTokenKind();
	s.next();

	// 改行のエスケープ
	if (s.is(TokenKind.BackSlash)) {
		s.next();
		s.expect(TokenKind.NewLine);
		s.next();
	}

	const expr = parsePratt(s, minBp);

	const endPos = expr.loc.end;

	switch (op) {
		case TokenKind.Plus: {
			if (expr.type === 'num') {
				return NODE('num', { value: expr.value }, startPos, endPos);
			}
			return NODE('plus', { expr }, startPos, endPos);
		}
		case TokenKind.Minus: {
			if (expr.type === 'num') {
				return NODE('num', { value: -1 * expr.value }, startPos, endPos);
			}
			return NODE('minus', { expr }, startPos, endPos);
		}
		case TokenKind.Not: {
			return NODE('not', { expr }, startPos, endPos);
		}
		default: {
			throw unexpectedTokenError(op, startPos);
		}
	}
}

function parseInfix(s: ITokenStream, left: Ast.Expression, minBp: number): Ast.Expression {
	const startPos = s.getPos();
	const op = s.getTokenKind();
	s.next();

	// 改行のエスケープ
	if (s.is(TokenKind.BackSlash)) {
		s.next();
		s.expect(TokenKind.NewLine);
		s.next();
	}

	if (op === TokenKind.Dot) {
		const name = parseObjectKey(s);
		s.next();

		return NODE('prop', {
			target: left,
			name,
		}, startPos, s.getPos());
	} else {
		const right = parsePratt(s, minBp);
		const endPos = s.getPos();

		switch (op) {
			case TokenKind.Hat: {
				return NODE('pow', { left, right }, startPos, endPos);
			}
			case TokenKind.Asterisk: {
				return NODE('mul', { left, right }, startPos, endPos);
			}
			case TokenKind.Slash: {
				return NODE('div', { left, right }, startPos, endPos);
			}
			case TokenKind.Percent: {
				return NODE('rem', { left, right }, startPos, endPos);
			}
			case TokenKind.Plus: {
				return NODE('add', { left, right }, startPos, endPos);
			}
			case TokenKind.Minus: {
				return NODE('sub', { left, right }, startPos, endPos);
			}
			case TokenKind.Lt: {
				return NODE('lt', { left, right }, startPos, endPos);
			}
			case TokenKind.LtEq: {
				return NODE('lteq', { left, right }, startPos, endPos);
			}
			case TokenKind.Gt: {
				return NODE('gt', { left, right }, startPos, endPos);
			}
			case TokenKind.GtEq: {
				return NODE('gteq', { left, right }, startPos, endPos);
			}
			case TokenKind.Eq2: {
				return NODE('eq', { left, right }, startPos, endPos);
			}
			case TokenKind.NotEq: {
				return NODE('neq', { left, right }, startPos, endPos);
			}
			case TokenKind.And2: {
				return NODE('and', { left, right }, startPos, endPos);
			}
			case TokenKind.Or2: {
				return NODE('or', { left, right }, startPos, endPos);
			}
			default: {
				throw unexpectedTokenError(op, startPos);
			}
		}
	}
}

function parsePostfix(s: ITokenStream, expr: Ast.Expression): Ast.Expression {
	const startPos = s.getPos();
	const op = s.getTokenKind();

	switch (op) {
		case TokenKind.OpenParen: {
			return parseCall(s, expr);
		}
		case TokenKind.OpenBracket: {
			s.next();
			const index = parseExpr(s, false);
			s.expect(TokenKind.CloseBracket);
			s.next();

			return NODE('index', {
				target: expr,
				index,
			}, startPos, s.getPos());
		}
		default: {
			throw unexpectedTokenError(op, startPos);
		}
	}
}

function parseAtom(s: ITokenStream, isStatic: boolean): Ast.Expression {
	const startPos = s.getPos();

	switch (s.getTokenKind()) {
		case TokenKind.IfKeyword: {
			if (isStatic) break;
			return parseIf(s);
		}
		case TokenKind.At: {
			if (isStatic) break;
			return parseFnExpr(s);
		}
		case TokenKind.MatchKeyword: {
			if (isStatic) break;
			return parseMatch(s);
		}
		case TokenKind.EvalKeyword: {
			if (isStatic) break;
			return parseEval(s);
		}
		case TokenKind.ExistsKeyword: {
			if (isStatic) break;
			return parseExists(s);
		}
		case TokenKind.Template: {
			const values: Ast.Expression[] = [];

			if (isStatic) break;

			for (const [i, element] of s.getToken().children!.entries()) {
				switch (element.kind) {
					case TokenKind.TemplateStringElement: {
						// トークンの終了位置を取得するために先読み
						const nextToken = s.getToken().children![i + 1] ?? s.lookahead(1);
						values.push(NODE('str', { value: element.value! }, element.pos, nextToken.pos));
						break;
					}
					case TokenKind.TemplateExprElement: {
						// スキャナで埋め込み式として事前に読み取っておいたトークン列をパースする
						const exprStream: ITokenStream = new TokenStream(element.children!);
						if (exprStream.is(TokenKind.NewLine)) {
							exprStream.next();
						}
						const expr = parseExpr(exprStream, false);
						if (exprStream.is(TokenKind.NewLine)) {
							exprStream.next();
						}
						exprStream.expect(TokenKind.EOF);
						values.push(expr);
						break;
					}
					default: {
						throw unexpectedTokenError(element.kind, element.pos);
					}
				}
			}

			s.next();
			return NODE('tmpl', { tmpl: values }, startPos, s.getPos());
		}
		case TokenKind.StringLiteral: {
			const value = s.getTokenValue();
			s.next();
			return NODE('str', { value }, startPos, s.getPos());
		}
		case TokenKind.NumberLiteral: {
			// TODO: validate number value
			const value = Number(s.getTokenValue());
			s.next();
			return NODE('num', { value }, startPos, s.getPos());
		}
		case TokenKind.TrueKeyword:
		case TokenKind.FalseKeyword: {
			const value = s.is(TokenKind.TrueKeyword);
			s.next();
			return NODE('bool', { value }, startPos, s.getPos());
		}
		case TokenKind.NullKeyword: {
			s.next();
			return NODE('null', {}, startPos, s.getPos());
		}
		case TokenKind.OpenBrace: {
			return parseObject(s, isStatic);
		}
		case TokenKind.OpenBracket: {
			return parseArray(s, isStatic);
		}
		case TokenKind.Identifier: {
			if (isStatic) break;
			return parseReference(s);
		}
		case TokenKind.OpenParen: {
			s.next();
			const expr = parseExpr(s, isStatic);
			s.expect(TokenKind.CloseParen);
			s.next();
			return expr;
		}
		case TokenKind.Sharp: {
			if (isStatic) break;
			return parseExprWithLabel(s);
		}
		case TokenKind.Plus: {
			if (!isStatic) break;
			s.next();
			if (s.getToken().hasLeftSpacing) {
				throw new AiScriptSyntaxError('cannot use spaces after sign', s.getPos());
			}
			if (s.is(TokenKind.NumberLiteral)) {
				const expr = parseExpr(s, true);
				if (expr.type === 'num') {
					return NODE('num', { value: expr.value }, startPos, expr.loc.end);
				}
			}
			throw unexpectedTokenError(s.getTokenKind(), s.getPos());
		}
		case TokenKind.Minus: {
			if (!isStatic) break;
			s.next();
			if (s.getToken().hasLeftSpacing) {
				throw new AiScriptSyntaxError('cannot use spaces after sign', s.getPos());
			}
			if (s.is(TokenKind.NumberLiteral)) {
				const expr = parseExpr(s, true);
				if (expr.type === 'num') {
					return NODE('num', { value: -1 * expr.value }, startPos, expr.loc.end);
				}
			}
			throw unexpectedTokenError(s.getTokenKind(), s.getPos());
		}
	}
	throw unexpectedTokenError(s.getTokenKind(), startPos);
}

/**
 * Call = "(" [Expr *(SEP Expr) [SEP]] ")"
*/
function parseCall(s: ITokenStream, target: Ast.Expression): Ast.Call {
	const startPos = s.getPos();
	const items: Ast.Expression[] = [];

	s.expect(TokenKind.OpenParen);
	s.next();

	if (s.is(TokenKind.NewLine)) {
		s.next();
	}

	while (!s.is(TokenKind.CloseParen)) {
		items.push(parseExpr(s, false));

		// separator
		switch (s.getTokenKind()) {
			case TokenKind.NewLine: {
				s.next();
				break;
			}
			case TokenKind.Comma: {
				s.next();
				if (s.is(TokenKind.NewLine)) {
					s.next();
				}
				break;
			}
			case TokenKind.CloseParen: {
				break;
			}
			case TokenKind.EOF: {
				throw new AiScriptUnexpectedEOFError(s.getPos());
			}
			default: {
				throw new AiScriptSyntaxError('separator expected', s.getPos());
			}
		}
	}

	s.expect(TokenKind.CloseParen);
	s.next();

	return NODE('call', {
		target,
		args: items,
	}, startPos, s.getPos());
}

/**
 * ```abnf
 * ExprWithLabel = "#" IDENT ":" Expr
 * ```
*/
function parseExprWithLabel(s: ITokenStream): Ast.If | Ast.Match | Ast.Block {
	const label = parseLabel(s);
	s.expect(TokenKind.Colon);
	s.next();

	const expr = parseExpr(s, false);
	switch (expr.type) {
		case 'if':
		case 'match':
		case 'block': {
			expr.label = label;
			return expr;
		}
		default: {
			throw new AiScriptSyntaxError('cannot use label for expression other than eval / if / match', expr.loc.start);
		}
	}
}

/**
 * ```abnf
 * If = "if" Expr BlockOrStatement *("elif" Expr BlockOrStatement) ["else" BlockOrStatement]
 * ```
*/
function parseIf(s: ITokenStream): Ast.If {
	const startPos = s.getPos();

	s.expect(TokenKind.IfKeyword);
	s.next();
	const cond = parseExpr(s, false);
	const then = parseBlockOrStatement(s);

	if (s.is(TokenKind.NewLine) && [TokenKind.ElifKeyword, TokenKind.ElseKeyword].includes(s.lookahead(1).kind)) {
		s.next();
	}

	const elseif: Ast.If['elseif'] = [];
	while (s.is(TokenKind.ElifKeyword)) {
		s.next();
		const elifCond = parseExpr(s, false);
		const elifThen = parseBlockOrStatement(s);
		if (s.is(TokenKind.NewLine) && [TokenKind.ElifKeyword, TokenKind.ElseKeyword].includes(s.lookahead(1).kind)) {
			s.next();
		}
		elseif.push({ cond: elifCond, then: elifThen });
	}

	let _else = undefined;
	if (s.is(TokenKind.ElseKeyword)) {
		s.next();
		_else = parseBlockOrStatement(s);
	}

	return NODE('if', { cond, then, elseif, else: _else }, startPos, s.getPos());
}

/**
 * ```abnf
 * FnExpr = "@" [TypeParams] Params [":" Type] Block
 * ```
*/
function parseFnExpr(s: ITokenStream): Ast.Fn {
	const startPos = s.getPos();

	s.expect(TokenKind.At);
	s.next();

	let typeParams: Ast.TypeParam[];
	if (s.is(TokenKind.Lt)) {
		typeParams = parseTypeParams(s);
	} else {
		typeParams = [];
	}

	const params = parseParams(s);

	let type: Ast.TypeSource | undefined;
	if (s.is(TokenKind.Colon)) {
		s.next();
		type = parseType(s);
	}

	const body = parseBlock(s);

	return NODE('fn', { typeParams, params, retType: type, children: body }, startPos, s.getPos());
}

/**
 * ```abnf
 * Match = "match" Expr "{" [(MatchCase *(SEP MatchCase) [SEP DefaultCase] [SEP]) / DefaultCase [SEP]] "}"
 * ```
*/
function parseMatch(s: ITokenStream): Ast.Match {
	const startPos = s.getPos();

	s.expect(TokenKind.MatchKeyword);
	s.next();
	const about = parseExpr(s, false);

	s.expect(TokenKind.OpenBrace);
	s.next();

	if (s.is(TokenKind.NewLine)) {
		s.next();
	}

	const qs: Ast.Match['qs'] = [];
	let x: Ast.Match['default'];
	if (s.is(TokenKind.CaseKeyword)) {
		qs.push(parseMatchCase(s));
		let sep = parseOptionalSeparator(s);
		while (s.is(TokenKind.CaseKeyword)) {
			if (!sep) {
				throw new AiScriptSyntaxError('separator expected', s.getPos());
			}
			qs.push(parseMatchCase(s));
			sep = parseOptionalSeparator(s);
		}
		if (s.is(TokenKind.DefaultKeyword)) {
			if (!sep) {
				throw new AiScriptSyntaxError('separator expected', s.getPos());
			}
			x = parseDefaultCase(s);
			parseOptionalSeparator(s);
		}
	} else if (s.is(TokenKind.DefaultKeyword)) {
		x = parseDefaultCase(s);
		parseOptionalSeparator(s);
	}

	s.expect(TokenKind.CloseBrace);
	s.next();

	return NODE('match', { about, qs, default: x }, startPos, s.getPos());
}

/**
 * ```abnf
 * MatchCase = "case" Expr "=>" BlockOrStatement
 * ```
*/
function parseMatchCase(s: ITokenStream): Ast.Match['qs'][number] {
	s.expect(TokenKind.CaseKeyword);
	s.next();
	const q = parseExpr(s, false);
	s.expect(TokenKind.Arrow);
	s.next();
	const a = parseBlockOrStatement(s);
	return { q, a };
}

/**
 * ```abnf
 * DefaultCase = "default" "=>" BlockOrStatement
 * ```
*/
function parseDefaultCase(s: ITokenStream): Ast.Match['default'] {
	s.expect(TokenKind.DefaultKeyword);
	s.next();
	s.expect(TokenKind.Arrow);
	s.next();
	return parseBlockOrStatement(s);
}

/**
 * ```abnf
 * Eval = "eval" Block
 * ```
*/
function parseEval(s: ITokenStream): Ast.Block {
	const startPos = s.getPos();

	s.expect(TokenKind.EvalKeyword);
	s.next();
	const statements = parseBlock(s);

	return NODE('block', { statements }, startPos, s.getPos());
}

/**
 * ```abnf
 * Exists = "exists" Reference
 * ```
*/
function parseExists(s: ITokenStream): Ast.Exists {
	const startPos = s.getPos();

	s.expect(TokenKind.ExistsKeyword);
	s.next();
	const identifier = parseReference(s);

	return NODE('exists', { identifier }, startPos, s.getPos());
}

/**
 * ```abnf
 * Reference = IDENT *(":" IDENT)
 * ```
*/
function parseReference(s: ITokenStream): Ast.Identifier {
	const startPos = s.getPos();

	const segs: string[] = [];
	while (true) {
		if (segs.length > 0) {
			if (s.is(TokenKind.Colon)) {
				if (s.getToken().hasLeftSpacing) {
					throw new AiScriptSyntaxError('Cannot use spaces in a reference.', s.getPos());
				}
				s.next();
				if (s.getToken().hasLeftSpacing) {
					throw new AiScriptSyntaxError('Cannot use spaces in a reference.', s.getPos());
				}
			} else {
				break;
			}
		}
		s.expect(TokenKind.Identifier);
		segs.push(s.getTokenValue());
		s.next();
	}
	return NODE('identifier', { name: segs.join(':') }, startPos, s.getPos());
}

/**
 * ```abnf
 * Object = "{" [(ObjectKey ":" Expr / IDENT) *(SEP (ObjectKey ":" Expr / IDENT)) [SEP]] "}"
 * ```
*/
function parseObject(s: ITokenStream, isStatic: boolean): Ast.Obj {
	const startPos = s.getPos();

	s.expect(TokenKind.OpenBrace);
	s.next();

	while (s.is(TokenKind.NewLine)) {
		s.next();
	}

	const map = new Map<string, Ast.Expression>();
	while (!s.is(TokenKind.CloseBrace)) {
		const startPos = s.getPos();

		const isIdentifierKey = s.is(TokenKind.Identifier);
		const k = parseObjectKey(s);
		if (map.has(k)) {
			throw new AiScriptSyntaxError(`Key ${k} is duplicated.`, s.getPos());
		}
		s.next();

		let v: Ast.Expression;

		if (!isIdentifierKey || isStatic) s.expect(TokenKind.Colon);
		if (s.is(TokenKind.Colon)) {
			s.next();

			v = parseExpr(s, isStatic);
		} else {
			v = NODE('identifier', { name: k }, startPos, s.getPos());
		}

		map.set(k, v);

		// separator
		switch (s.getTokenKind()) {
			case TokenKind.NewLine:
			case TokenKind.Comma: {
				s.next();
				while (s.is(TokenKind.NewLine)) {
					s.next();
				}
				break;
			}
			case TokenKind.CloseBrace: {
				break;
			}
			case TokenKind.EOF: {
				throw new AiScriptUnexpectedEOFError(s.getPos());
			}
			default: {
				throw new AiScriptSyntaxError('separator expected', s.getPos());
			}
		}
	}

	s.expect(TokenKind.CloseBrace);
	s.next();

	return NODE('obj', { value: map }, startPos, s.getPos());
}

/**
 * ```abnf
 * ObjectKey = IDENT / StringLiteral / Keyword
 * ```
 */
function parseObjectKey(s: ITokenStream): string {
	const tokenKind = s.getTokenKind();

	if (tokenKind === TokenKind.Identifier) {
		return s.getTokenValue();
	}

	if (tokenKind === TokenKind.StringLiteral) {
		return s.getTokenValue();
	}

	if (isKeywordTokenKind(tokenKind)) {
		return keywordTokenKindToString(tokenKind);
	}

	throw unexpectedTokenError(tokenKind, s.getPos());
}

/**
 * ```abnf
 * Array = "[" [Expr *(SEP Expr) [SEP]] "]"
 * ```
*/
function parseArray(s: ITokenStream, isStatic: boolean): Ast.Arr {
	const startPos = s.getPos();

	s.expect(TokenKind.OpenBracket);
	s.next();

	while (s.is(TokenKind.NewLine)) {
		s.next();
	}

	const value = [];
	while (!s.is(TokenKind.CloseBracket)) {
		value.push(parseExpr(s, isStatic));

		// separator
		switch (s.getTokenKind()) {
			case TokenKind.NewLine:
			case TokenKind.Comma: {
				s.next();
				while (s.is(TokenKind.NewLine)) {
					s.next();
				}
				break;
			}
			case TokenKind.CloseBracket: {
				break;
			}
			case TokenKind.EOF: {
				throw new AiScriptUnexpectedEOFError(s.getPos());
			}
			default: {
				throw new AiScriptSyntaxError('separator expected', s.getPos());
			}
		}
	}

	s.expect(TokenKind.CloseBracket);
	s.next();

	return NODE('arr', { value }, startPos, s.getPos());
}

//#region Pratt parsing

type PrefixInfo = { opKind: 'prefix', kind: TokenKind, bp: number };
type InfixInfo = { opKind: 'infix', kind: TokenKind, lbp: number, rbp: number };
type PostfixInfo = { opKind: 'postfix', kind: TokenKind, bp: number };
type OpInfo = PrefixInfo | InfixInfo | PostfixInfo;

function parsePratt(s: ITokenStream, minBp: number): Ast.Expression {
	// pratt parsing
	// https://matklad.github.io/2020/04/13/simple-but-powerful-pratt-parsing.html

	let left: Ast.Expression;

	const tokenKind = s.getTokenKind();
	const prefix = operators.find((x): x is PrefixInfo => x.opKind === 'prefix' && x.kind === tokenKind);
	if (prefix != null) {
		left = parsePrefix(s, prefix.bp);
	} else {
		left = parseAtom(s, false);
	}

	while (true) {
		// 改行のエスケープ
		if (s.is(TokenKind.BackSlash)) {
			s.next();
			s.expect(TokenKind.NewLine);
			s.next();
		}

		const tokenKind = s.getTokenKind();

		const postfix = operators.find((x): x is PostfixInfo => x.opKind === 'postfix' && x.kind === tokenKind);
		if (postfix != null) {
			if (postfix.bp < minBp) {
				break;
			}

			if ([TokenKind.OpenBracket, TokenKind.OpenParen].includes(tokenKind) && s.getToken().hasLeftSpacing) {
				// 前にスペースがある場合は後置演算子として処理しない
			} else {
				left = parsePostfix(s, left);
				continue;
			}
		}

		const infix = operators.find((x): x is InfixInfo => x.opKind === 'infix' && x.kind === tokenKind);
		if (infix != null) {
			if (infix.lbp < minBp) {
				break;
			}

			left = parseInfix(s, left, infix.rbp);
			continue;
		}

		break;
	}

	return left;
}

//#endregion Pratt parsing
