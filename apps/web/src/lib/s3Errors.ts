const RULES: [RegExp, string][] = [
  [/InvalidAccessKeyId|SignatureDoesNotMatch|InvalidSecurity|invalid.*access key/i, "S3 refused these keys. Check the access key and secret, and that the key is still active."],
  [/ExpiredToken|token.*expired/i, "These temporary credentials have expired. Run it again to get new ones."],
  [/NoSuchBucket|bucket does not exist/i, "That bucket doesn't exist, or is in another account. Check its name."],
  [/PermanentRedirect|AuthorizationHeaderMalformed|\b301\b/, "This bucket is in a different region. Enter its region."],
  [/AccessDenied|\b403\b|Forbidden/i, "S3 refused access. Allow this login to list the folder and to write there. A bucket policy or firewall can also block it."],
  [/Could not resolve|name resolution|Could not connect|could not be established|Connection refused|timed out|Timeout/i, "Basalt couldn't reach this bucket. Check the address, and that its firewall allows this server."],
];

/** An S3 error someone can act on. Raw ones are long and hold request details, so a known one is replaced whole and an unknown one keeps only its first line. */
export const s3Message = (message: string) => RULES.find(([re]) => re.test(message))?.[1] ?? message.split("\n")[0];
