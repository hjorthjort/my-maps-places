const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/drive.file';

export function getGoogleOAuthClientId() {
  return process.env.GOOGLE_OAUTH_CLIENT_ID || '';
}

export function getGoogleSheetsScope() {
  return SHEETS_SCOPE;
}

export async function createGoogleSheet({ accessToken, title, sheetPayload }) {
  if (!accessToken) {
    throw new Error('Missing Google access token');
  }

  const spreadsheet = await googleFetch('https://sheets.googleapis.com/v4/spreadsheets', accessToken, {
    method: 'POST',
    body: JSON.stringify({
      properties: {
        title,
      },
    }),
  });

  const spreadsheetId = spreadsheet.spreadsheetId;
  const spreadsheetUrl = spreadsheet.spreadsheetUrl;
  const sheetId = spreadsheet.sheets?.[0]?.properties?.sheetId ?? 0;
  const sheetTitle = spreadsheet.sheets?.[0]?.properties?.title ?? 'Sheet1';

  const values = [sheetPayload.headers, ...sheetPayload.rows.map((row) => row.values)];

  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(sheetTitle)}!A1?valueInputOption=RAW`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify({
        range: `${sheetTitle}!A1`,
        majorDimension: 'ROWS',
        values,
      }),
    },
  );

  const requests = [
    {
      updateSheetProperties: {
        properties: {
          sheetId,
          gridProperties: {
            frozenRowCount: 1,
          },
        },
        fields: 'gridProperties.frozenRowCount',
      },
    },
    {
      repeatCell: {
        range: {
          sheetId,
          startRowIndex: 0,
          endRowIndex: 1,
          startColumnIndex: 0,
          endColumnIndex: sheetPayload.headers.length,
        },
        cell: {
          userEnteredFormat: {
            backgroundColorStyle: {
              rgbColor: {
                red: 0.07,
                green: 0.46,
                blue: 0.43,
              },
            },
            textFormat: {
              bold: true,
              foregroundColorStyle: {
                rgbColor: {
                  red: 1,
                  green: 1,
                  blue: 1,
                },
              },
            },
          },
        },
        fields: 'userEnteredFormat(backgroundColorStyle,textFormat)',
      },
    },
    {
      autoResizeDimensions: {
        dimensions: {
          sheetId,
          dimension: 'COLUMNS',
          startIndex: 0,
          endIndex: sheetPayload.headers.length,
        },
      },
    },
  ];

  sheetPayload.rows.forEach((row, index) => {
    if (!row.sensitive) {
      return;
    }

    requests.push({
      repeatCell: {
        range: {
          sheetId,
          startRowIndex: index + 1,
          endRowIndex: index + 2,
          startColumnIndex: 9,
          endColumnIndex: 12,
        },
        cell: {
          userEnteredFormat: {
            backgroundColorStyle: {
              rgbColor: {
                red: 0.98,
                green: 0.90,
                blue: 0.90,
              },
            },
          },
        },
        fields: 'userEnteredFormat.backgroundColorStyle',
      },
    });
  });

  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({ requests }),
    },
  );

  return {
    spreadsheetId,
    spreadsheetUrl,
  };
}

async function googleFetch(url, accessToken, init) {
  const response = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });

  if (!response.ok) {
    const message = await response.text();
    throw new Error(`Google API request failed: ${response.status} ${message}`);
  }

  return response.json();
}
