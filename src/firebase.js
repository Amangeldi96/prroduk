import { initializeApp } from "firebase/app";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyDzKW70LwrQZqOYSIXEvJFsHHUoGLjKlC0",
  authDomain: "produk-d38e2.firebaseapp.com",
  projectId: "produk-d38e2",
  storageBucket: "produk-d38e2.firebasestorage.app",
  messagingSenderId: "488399668050",
  appId: "1:488399668050:web:b6ec94d174f7ba5844b08b",
  measurementId: "G-9GVXS780J9"
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
