# 🌾 AgriSense AI — Farmer Decision Support System

<p align="center">
  <img src="https://img.shields.io/badge/AI-Powered-green?style=for-the-badge"/>
  <img src="https://img.shields.io/badge/IoT-Enabled-blue?style=for-the-badge"/>
  <img src="https://img.shields.io/badge/Smart-Farming-orange?style=for-the-badge"/>
</p>

<p align="center">
  🚀 <b>From Soil to Sale — Powered by AI</b>
</p>

---

## 📌 Overview

**AgriSense AI** is an intelligent farming platform that empowers farmers with data-driven decisions across the entire agricultural lifecycle — from **crop selection to market selling**.

It integrates **Artificial Intelligence, IoT, and real-time analytics** to improve productivity, reduce risks, and maximize profits.

---

## ❗ Problem Statement

Farmers struggle with:

- ❌ Incorrect crop selection  
- ❌ Unpredictable weather conditions  
- ❌ Inefficient irrigation  
- ❌ Pest & disease attacks  
- ❌ Low profits due to middlemen  

👉 **Impact:** Low yield, high loss, and unstable income

---

## 💡 Solution

A unified smart platform that provides:

- 📱 End-to-end farming assistance  
- 🧠 AI-powered decision making  
- 🌐 Real-time insights  

> **“One Smart App for Complete Farming Decisions”**

---

## ⚙️ Core Features

### 🌱 Smart Crop Recommendation
- AI suggests best crop based on soil + climate data

### 💧 Smart Irrigation System
- IoT sensors monitor soil moisture  
- Automated irrigation decisions  

### 🌦️ Weather Intelligence
- Real-time weather tracking  
- Alerts for extreme conditions  

### 🐛 Disease & Pest Detection
- Image-based AI detection (CNN)  
- Instant treatment suggestions  

### 📊 Yield Prediction
- Forecast crop production using ML models  

### 💰 Smart Market Insights
- Live mandi prices  
- Future price prediction  

### 🏛️ Government Scheme Integration
- PM-KISAN, Fasal Bima & more  

### 📰 Live Farmer News
- Node.js proxy loads live news through `/api/news`
- Farmer-focused news is filtered in the browser
- Disaster-management safety advisory remains available when the news service is offline

## ▶️ Run the Live News Demo

Install Node.js 18 or newer, then run from the project folder:

```bash
$env:SMARTFARM_ADMIN_USERNAME = "admin"
$env:SMARTFARM_ADMIN_PASSWORD = "choose-a-long-private-password"
npm start
```

Open `http://localhost:3000` in a browser. Set a private admin username and password in the environment before starting the server; there is no hardcoded admin password. Farmer accounts are registered and authenticated by the server, passwords are stored as scrypt hashes, and farmer records are served only through admin-authenticated API routes. The server stores these records in `.smartfarm-farmers.json`, which is blocked from static access.

The **Refresh Live News** button will use the local Node endpoint and fall back to built-in farmer and disaster-management updates if the upstream news service is unavailable.

The voice assistant answers questions about supported crops and soils using the built-in illustrative frequency table, and can speak replies in English, Hindi, or Punjabi. The values are not measured agricultural research, best-soil recommendations, or yield predictions. Microphone input requires browser speech-recognition support, a secure origin (HTTPS or localhost), and microphone permission for the site. If access is blocked, allow it in the browser's site permissions or type a question instead.

---

## 🏗️ System Architecture

```bash
Sensors → Cloud → AI Engine → Mobile App → Farmer
                    ↑
           Weather + Market APIs

Contact Me :
Email : amanranout53@gmail.com
LinkedIn : https://www.linkedin.com
GitHub : https://github.com
