RNSIT CAMPUS NAVIGATION — FULL INTEGRATED PROJECT

Includes:
- Main campus portal
- 3D campus simulation
- Faculty Finder (availability, cabin details and meeting requests)
- Student Search (USN lookup, section timetable, classroom, lab batch)

RUN ON WINDOWS (VS CODE)
1. Install Node.js LTS and Python 3.
2. Open this folder in VS Code.
3. In the terminal, install Node packages:
       npm install
4. Install the Student Search Python dependency:
       py -m pip install -r student_app/requirements.txt
   If `py` is unavailable, use:
       python -m pip install -r student_app/requirements.txt
5. Start the complete app:
       npm start
6. Open http://localhost:3000

From the home page:
- 3D Simulation -> Enter Simulation
- Faculty Search -> Find Faculty
- Student Search Engine -> Search Students

IMPORTANT
- Do not use VS Code Live Server. Run with `npm start`.
- The Node server starts the Student Search Flask API automatically on localhost port 5000.
- The Student Search timetable database is in student_app/timetable.db.
- The 3D simulator uses online Three.js/OrbitControls CDNs, so internet is required.
- Faculty email notifications require SMTP configuration; without it, booking requests are stored but email notifications may not send.
- Keep teacher_links.csv private. It contains secret teacher dashboard links.
- The student database currently contains the records supplied in the uploaded project. Verify permission and accuracy before deploying publicly.
