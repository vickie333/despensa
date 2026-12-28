const fs = require('fs');
const path = require('path');

/** In google-services.json, `client_type: 3` marks the web OAuth client. */
const WEB_CLIENT_TYPE = 3;

/**
 * The web client id Google Sign-In needs for an ID token, read from google-services.json so
 * nobody copies it by hand. Null when the file or the client is missing: the app still builds,
 * and Google sign-in reports that it is not set up.
 */
function readGoogleWebClientId() {
  try {
    const contents = fs.readFileSync(path.join(__dirname, 'google-services.json'), 'utf8');
    const oauthClients = JSON.parse(contents).client.flatMap((client) => client.oauth_client ?? []);
    const webClient = oauthClients.find((oauthClient) => oauthClient.client_type === WEB_CLIENT_TYPE);
    return webClient?.client_id ?? null;
  } catch {
    return null;
  }
}

module.exports = ({ config }) => ({
  ...config,
  extra: { ...config.extra, googleWebClientId: readGoogleWebClientId() },
});
