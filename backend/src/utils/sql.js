/**
 * Escapes LIKE/ILIKE wildcards so user search text is matched literally
 * ("50%" must not match everything). Still pass the result as a $param.
 */
function escapeLike(text) {
  return text.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

module.exports = { escapeLike };
