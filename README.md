# Соода тизмеси v3 (React + Vite + Firebase + ImgBB + QR)

## Firestore Rules
Firebase Console -> Firestore Database -> Rules ичинде:

```javascript
rules_version = '2';

service cloud.firestore {
  match /databases/{database}/documents {
    match /shopping_items_v2/{document=**} {
      allow read, write: if true;
    }
    match /shopping_folders_v2/{document=**} {
      allow read, write: if true;
    }
    match /shopping_receipts_v2/{document=**} {
      allow read, write: if true;
    }
  }
}
```

## Иштетүү
```bash
npm install
npm run dev
```
