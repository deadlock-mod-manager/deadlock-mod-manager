use crate::error::{KvError, Result};

// Each `!` and `(` recurses; a cap turns hostile nesting into an error instead
// of a stack overflow.
const MAX_NESTING: usize = 64;

/// Evaluate a KeyValues condition without assigning meanings to its symbols.
/// The resolver returns `None` for unsupported symbols. Every operand is parsed
/// so malformed syntax and unsupported symbols are reported even in an otherwise
/// decisive boolean expression. Parsing documents never evaluates conditions.
pub fn evaluate_condition(raw: &str, resolve: impl FnMut(&str) -> Option<bool>) -> Result<bool> {
    let fail = |reason: String| KvError::InvalidCondition {
        condition: raw.to_string(),
        reason,
    };
    let expression = raw
        .strip_prefix('[')
        .and_then(|text| text.strip_suffix(']'))
        .ok_or_else(|| fail("expected surrounding brackets".into()))?;
    let mut parser = Expression {
        remaining: expression,
        resolve,
        depth: 0,
    };
    let value = parser.or().map_err(fail)?;
    if !parser.remaining.trim().is_empty() {
        return Err(fail("unexpected trailing input".into()));
    }
    Ok(value)
}

struct Expression<'a, F> {
    remaining: &'a str,
    resolve: F,
    depth: usize,
}

impl<F: FnMut(&str) -> Option<bool>> Expression<'_, F> {
    fn take(&mut self, token: &str) -> bool {
        self.remaining = self.remaining.trim_start();
        if let Some(rest) = self.remaining.strip_prefix(token) {
            self.remaining = rest;
            true
        } else {
            false
        }
    }

    fn or(&mut self) -> std::result::Result<bool, String> {
        let mut value = self.and()?;
        while self.take("||") {
            value |= self.and()?;
        }
        Ok(value)
    }

    fn and(&mut self) -> std::result::Result<bool, String> {
        let mut value = self.atom()?;
        while self.take("&&") {
            value &= self.atom()?;
        }
        Ok(value)
    }

    fn atom(&mut self) -> std::result::Result<bool, String> {
        if self.take("!") {
            return self.nested(|parser| parser.atom().map(|value| !value));
        }
        if self.take("(") {
            return self.nested(|parser| {
                let value = parser.or()?;
                if !parser.take(")") {
                    return Err("missing ')'".into());
                }
                Ok(value)
            });
        }
        self.take("$");
        let length = self
            .remaining
            .find(|character: char| !character.is_ascii_alphanumeric() && character != '_')
            .unwrap_or(self.remaining.len());
        if length == 0 {
            return Err("expected a symbol".into());
        }
        let name = &self.remaining[..length];
        self.remaining = &self.remaining[length..];
        (self.resolve)(name).ok_or_else(|| format!("unsupported symbol {name:?}"))
    }

    fn nested(
        &mut self,
        parse: impl FnOnce(&mut Self) -> std::result::Result<bool, String>,
    ) -> std::result::Result<bool, String> {
        if self.depth == MAX_NESTING {
            return Err(format!("nesting deeper than {MAX_NESTING}"));
        }
        self.depth += 1;
        let value = parse(self);
        self.depth -= 1;
        value
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn symbols(name: &str) -> Option<bool> {
        match name {
            "ON" => Some(true),
            "OFF" => Some(false),
            _ => None,
        }
    }

    #[test]
    fn boolean_precedence_parentheses_and_negation() {
        for (raw, expected) in [
            ("[$ON]", true),
            ("[!$ON]", false),
            ("[!$OFF]", true),
            ("[$ON || $OFF && $OFF]", true),
            ("[($ON || $OFF) && $OFF]", false),
            ("[!($ON && $OFF) && $ON]", true),
            ("[ ON && !OFF ]", true),
        ] {
            assert_eq!(evaluate_condition(raw, symbols).unwrap(), expected, "{raw}");
        }
    }

    #[test]
    fn the_caller_owns_symbol_meanings() {
        assert!(evaluate_condition("[$CUSTOM]", |_| Some(true)).unwrap());
        assert!(!evaluate_condition("[$CUSTOM]", |_| Some(false)).unwrap());
        assert!(evaluate_condition("[$CUSTOM]", |_| None).is_err());
    }

    #[test]
    fn rejects_malformed_and_unsupported_operands_in_all_branches() {
        for raw in [
            "[$CUSTOM]",
            "[$ON || $CUSTOM]",
            "[$OFF && $CUSTOM]",
            "[$ON ||]",
            "[$OFF &&]",
            "[($ON]",
            "[$ON trailing]",
            "[]",
            "[$]",
            "[!]",
            "[$ON",
            "$ON]",
            "[$ON & $OFF]",
            "[$ON) ]",
        ] {
            assert!(evaluate_condition(raw, symbols).is_err(), "accepted {raw}");
        }
    }

    #[test]
    fn hostile_nesting_is_an_error_not_a_stack_overflow() {
        let nested = |prefix: &str, suffix: &str, depth: usize| {
            format!("[{}$ON{}]", prefix.repeat(depth), suffix.repeat(depth))
        };
        for (prefix, suffix) in [("!", ""), ("(", ")")] {
            assert!(evaluate_condition(&nested(prefix, suffix, MAX_NESTING), symbols).is_ok());
            assert!(evaluate_condition(&nested(prefix, suffix, 1_000_000), symbols).is_err());
        }
    }
}
