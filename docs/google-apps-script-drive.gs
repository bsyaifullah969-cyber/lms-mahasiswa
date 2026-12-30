/**
 * Google Apps Script Web App — Bridge Upload Penugasan LMS ke Google Drive Pribadi
 *
 * Cara Pasang (1 Menit):
 * 1. Buka https://script.google.com/ -> New Project.
 * 2. Paste seluruh kode ini, simpan.
 * 3. Klik Deploy -> New deployment -> Type: Web app.
 *    - Execute as: Me (akun Google Drive Anda)
 *    - Who has access: Anyone
 * 4. Salin Web app URL dan masukkan ke Vercel Environment Variables:
 *    - GOOGLE_DRIVE_APPS_SCRIPT_URL = <URL Web App Anda>
 *    - (Opsional) GOOGLE_DRIVE_ROOT_FOLDER_ID = <ID folder induk di Drive Anda>
 *    - (Opsional) GOOGLE_DRIVE_APPS_SCRIPT_SECRET = <token rahasia>
 */

var EXPECTED_SECRET = ""; // Opsional: samakan dengan GOOGLE_DRIVE_APPS_SCRIPT_SECRET

function doPost(e) {
  try {
    var payload = JSON.parse(e.postData.contents);
    if (EXPECTED_SECRET && payload.secret !== EXPECTED_SECRET) {
      return jsonOut({ ok: false, error: "Secret tidak valid." });
    }

    var parentFolder = payload.rootFolderId
      ? DriveApp.getFolderById(payload.rootFolderId)
      : DriveApp.getRootFolder();

    var folderName = payload.folderName || "LMS Penugasan";
    var folders = parentFolder.getFoldersByName(folderName);
    var courseFolder = folders.hasNext()
      ? folders.next()
      : parentFolder.createFolder(folderName);

    var bytes = Utilities.base64Decode(payload.base64);
    var blob = Utilities.newBlob(
      bytes,
      payload.mimeType || "application/octet-stream",
      payload.fileName || "tugas"
    );

    var file = courseFolder.createFile(blob);
    try {
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    } catch (shareErr) {
      // Tetap lanjutkan jika kebijakan Drive membatasi sharing publik
    }

    return jsonOut({
      ok: true,
      fileId: file.getId(),
      webViewLink: file.getUrl(),
      folderName: courseFolder.getName(),
    });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  }
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
