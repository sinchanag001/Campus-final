# 🏫 RNSIT Smart Campus Navigation System

An integrated campus navigation platform designed to make navigating the RNS Institute of Technology (RNSIT) campus easier, smarter, and more accessible for students, faculty, and visitors.

The system combines interactive campus maps, 3D visualization, faculty discovery, appointment booking, student timetable access, and emergency assistance in one platform.

## 🚀 Features

### 🗺️ Interactive Campus Navigation
- **3D Campus View:** Explore the campus through an interactive 3D environment.
- **2D Map Navigation:** Navigate campus locations using an interactive map.
- **Live Location Tracking:** Detect the user's current location and display movement on the map.
- **Smart Route Finding:** Find routes between campus locations.
- **Shortest Path Algorithm:** Uses Dijkstra's algorithm for route optimization.

### 👨‍🏫 Faculty Finder
- Search and discover faculty members.
- View faculty profiles and cabin information.
- Check faculty availability using timetable information.
- Request appointments with faculty members.

### 📅 Appointment Management
- Submit appointment requests to faculty.
- Receive email notifications about booking requests.
- Faculty can accept or reject requests through email links.
- Students receive email updates about appointment decisions.

### 🎓 Student Timetable
- Access student timetable information.
- View academic schedule details through the integrated timetable service.

### 🆘 Emergency SOS
- Access emergency assistance through the SOS feature.
- Quickly initiate an emergency alert when needed.

## 🛠️ Technology Stack

| Component | Technologies |
|---|---|
| Frontend | HTML, CSS, JavaScript |
| Backend | Node.js, Express.js |
| Database | SQLite |
| 3D Visualization | Three.js |
| 2D Mapping | Leaflet.js |
| Shortest Path | Dijkstra's Algorithm |
| Timetable Service | Python, Flask |
| Email Notifications | Nodemailer |

## 📁 Project Structure

```text
RNSIT-Campus-Navigation/
│
├── public/
│   ├── HTML pages
│   ├── CSS files
│   ├── JavaScript files
│   ├── images and assets
│   └── campus visualization assets
│
├── student_app/
│   ├── app.py
│   └── requirements.txt
│
├── server.js
├── notify.js
├── availability.js
├── schema.sql
├── seed.sql
├── schema_booking.sql
├── package.json
├── package-lock.json
├── .gitignore
└── README.md
```

*The structure above is an overview; actual folders and files may vary.*

## ⚙️ Installation and Setup

### Prerequisites
- Node.js and npm
- Python 3
- Git

### 1. Clone the Repository

```bash
git clone https://github.com/sinchanag001/Campus-final.git
cd Campus-final
```

### 2. Install Node.js Dependencies

```bash
npm install
```

### 3. Install Python Dependencies

```bash
python -m pip install -r student_app/requirements.txt
```

### 4. Configure Environment Variables

Create a `.env` file in the root directory and configure the required environment variables.

Add your SMTP credentials, email action secret, and application URL as required by the project.

**Important:** Never upload `.env` or private credentials to GitHub.

### 5. Start the Application

```bash
npm start
```

If the student timetable Flask service is not started automatically, open another terminal:

```bash
cd student_app
python app.py
```

### 6. Open the Website

```text
http://localhost:3000
```

## 🎯 Project Objectives

- Simplify navigation within the campus.
- Provide an interactive and immersive campus exploration experience.
- Help students locate faculty members and their cabins.
- Streamline faculty appointment requests and communication.
- Provide convenient access to student timetable information.
- Improve campus safety through emergency assistance.

## 🔮 Future Scope

- Enhanced indoor navigation.
- Improved real-time positioning.
- Integration with additional campus services.
- More advanced 3D campus visualization.
- Mobile application support.

## 👩‍💻 Developed For

**RNS Institute of Technology (RNSIT)**  
Computer Science and Engineering

---

**RNSIT Smart Campus Navigation System**  
*Making campus exploration smarter, simpler, and more accessible.*
