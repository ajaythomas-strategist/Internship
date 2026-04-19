from datetime import datetime
import io
import os
import gspread
from oauth2client.service_account import ServiceAccountCredentials
from googleapiclient.discovery import build
from google.oauth2 import service_account
from googleapiclient.http import MediaIoBaseUpload
from dotenv import load_dotenv

load_dotenv()

SHEET_ID = os.getenv("GOOGLE_SHEET_ID")
DRIVE_FOLDER_ID = os.getenv("GOOGLE_DRIVE_FOLDER_ID")
CREDENTIALS_FILE = os.getenv("GOOGLE_APPLICATION_CREDENTIALS", "credentials.json")

# Define the scope
scopes = [
    'https://www.googleapis.com/auth/spreadsheets',
    'https://www.googleapis.com/auth/drive'
]

# Worksheets Mapping
WORKSHEETS = {
    'Users': ['UserID', 'Name', 'Identifier', 'Password', 'Role', 'Status', 'SupervisorID', 'GroupID', 'Mobile', 'ProfilePhoto'],
    'Groups': ['GroupID', 'GroupName', 'SupervisorID'],
    'GroupMembers': ['GroupID', 'InternID'],
    'AttendanceLogs': ['LogID', 'UserID', 'Action', 'Timestamp', 'Latitude', 'Longitude', 'IsOffSite'],
    'TaskMaster': ['TaskID', 'TaskName', 'Description', 'ExpectedTime', 'Notes', 'Subtasks', 'TaskType'],
    'TaskAssignment': ['AssignmentID', 'TaskID', 'AssignedTo', 'AssignedBy', 'Deadline', 'Status', 'IsRework'],
    'TaskLogs': ['LogID', 'TaskID', 'UserID', 'StartTime', 'EndTime', 'Duration', 'Status', 'AttemptNo'],
    'Calendar': ['CalendarID', 'TaskID', 'UserID', 'Date', 'StartTime', 'EndTime', 'Recurrence', 'EndDate'],
    'Files': ['FileID', 'UserID', 'TaskID', 'FileName', 'DriveLink', 'Status', 'Comments'],
    'Leaves': ['LeaveID', 'UserID', 'Date', 'Reason', 'Status'],
    'Messages': ['MessageID', 'SenderID', 'ReceiverID', 'GroupID', 'Message', 'Timestamp', 'FileLink'],
    'Notifications': ['NotificationID', 'Title', 'Message', 'Type', 'TargetRole', 'TargetGroup', 'TargetSupervisorID', 'CreatedBy', 'Timestamp', 'IsRead']
}

def get_gspread_client():
    if not os.path.exists(CREDENTIALS_FILE):
        return None
    creds = ServiceAccountCredentials.from_json_keyfile_name(CREDENTIALS_FILE, scopes)
    client = gspread.authorize(creds)
    return client

def get_drive_client():
    if not os.path.exists(CREDENTIALS_FILE):
        return None
    creds = service_account.Credentials.from_service_account_file(CREDENTIALS_FILE, scopes=scopes)
    service = build('drive', 'v3', credentials=creds)
    return service

def init_db():
    """Initializes the worksheets if they do not exist."""
    print(f"🔍 DEBUG: Creds File Path: {os.path.abspath(CREDENTIALS_FILE)}")
    print(f"🔍 DEBUG: SHEET_ID defined: {'Yes' if SHEET_ID else 'No'}")
    
    client = get_gspread_client()
    if not client or not SHEET_ID:
        print("❌ ERROR: Sheets API Client or SHEET_ID not configured.")
        print("Please check your .env file and ensure credentials.json exists.")
        return
        
    try:
        sh = client.open_by_key(SHEET_ID)
    except Exception as e:
        print(f"Failed to open sheet {SHEET_ID}: {e}")
        return

    existing_worksheets = [ws.title for ws in sh.worksheets()]
    
    for ws_name, columns in WORKSHEETS.items():
        if ws_name not in existing_worksheets:
            print(f"Creating worksheet: {ws_name}")
            ws = sh.add_worksheet(title=ws_name, rows="1000", cols=str(max(10, len(columns))))
            ws.append_row(columns)
        else:
            ws = sh.worksheet(ws_name)
            # Ensure headers exist
            headers = ws.row_values(1)
            if not headers:
                ws.append_row(columns)
                
    # Create Default SuperAdmin User
    admin_identifier = 'ajay.thestrategist@gmail.com'
    admin_user = fetch_one('Users', 'Identifier', admin_identifier)
    if not admin_user:
        insert_row('Users', {
            'UserID': generate_id('Users', 'UserID'),
            'Name': 'Ajay Thomas',
            'Identifier': admin_identifier,
            'Password': 'AjayThomas@1',
            'Role': 'SuperAdmin',
            'Status': 'Approved',
            'SupervisorID': '',
            'GroupID': '',
            'Mobile': '0000000000'
        })

# CRITICAL CRUD WRAPPERS

MOCK_DB = {ws: [] for ws in WORKSHEETS.keys()}
# Inject the requested SuperAdmin user for immediate local testing
MOCK_DB['Users'] = [{
    'UserID': 1, 
    'Name': 'Ajay Thomas', 
    'Identifier': 'ajay.thestrategist@gmail.com', 
    'Password': 'AjayThomas@1', 
    'Role': 'SuperAdmin', 
    'Status': 'Approved', 
    'SupervisorID': '', 
    'GroupID': '',
    'Mobile': '0000000000',
    'ProfilePhoto': ''
}]

def fetch_all(sheet_name):
    client = get_gspread_client()
    if not client: return MOCK_DB.get(sheet_name, [])
    
    sh = client.open_by_key(SHEET_ID)
    return sh.worksheet(sheet_name).get_all_records(expected_headers=WORKSHEETS[sheet_name])

def fetch_many(sheet_name, key, value):
    records = fetch_all(sheet_name)
    return [r for r in records if str(r.get(key, '')) == str(value)]

def fetch_one(sheet_name, key, value):
    results = fetch_many(sheet_name, key, value)
    return results[0] if results else None

def generate_id(sheet_name, id_col):
    records = fetch_all(sheet_name)
    if not records: return 1
    ids = [int(r[id_col]) for r in records if str(r.get(id_col, '')).isdigit()]
    return max(ids) + 1 if ids else 1

def insert_row(sheet_name, data_dict):
    client = get_gspread_client()
    if not client:
        MOCK_DB[sheet_name].append(data_dict)
        return True
        
    sh = client.open_by_key(SHEET_ID)
    ws = sh.worksheet(sheet_name)
    headers = WORKSHEETS[sheet_name]
    ws.append_row([str(data_dict.get(h, '')) for h in headers])
    return True

def update_row(sheet_name, search_key, search_value, update_data):
    client = get_gspread_client()
    if not client:
        for r in MOCK_DB[sheet_name]:
            if str(r.get(search_key, '')) == str(search_value):
                r.update(update_data)
                return True
        return False
        
    sh = client.open_by_key(SHEET_ID)
    ws = sh.worksheet(sheet_name)
    headers = ws.row_values(1)
    if search_key not in headers: return False
    
    cell_list = ws.findall(str(search_value), in_column=headers.index(search_key) + 1)
    if not cell_list: return False
    
    row_idx = cell_list[0].row
    for k, v in update_data.items():
        if k in headers:
            ws.update_cell(row_idx, headers.index(k) + 1, str(v))
    return True

def get_next_attempt(task_id, user_id):
    user_logs = [l for l in fetch_all('TaskLogs') if str(l['TaskID']) == str(task_id) and str(l['UserID']) == str(user_id)]
    attempts = [int(str(l['AttemptNo'])) for l in user_logs if str(l.get('AttemptNo', '')).isdigit()]
    return max(attempts) + 1 if attempts else 1

# === FILE MANAGEMENT (Google Drive Interaction) ===

def upload_file_to_drive(file_obj, filename, user_id, task_id=""):
    """Uploads a file to the defined Google Drive Folder."""
    service = get_drive_client()
    if not service or not DRIVE_FOLDER_ID:
        print("Drive client or Folder ID missing. Simulated upload.")
        link = "https://drive.google.com/mock-link"
    else:
        # Detect mimetype
        ext = filename.split('.')[-1].lower() if '.' in filename else ''
        mime_map = {'jpg': 'image/jpeg', 'jpeg': 'image/jpeg', 'png': 'image/png', 'pdf': 'application/pdf', 'docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'}
        mimetype = mime_map.get(ext, 'application/octet-stream')
        
        file_metadata = {
            'name': filename,
            'parents': [DRIVE_FOLDER_ID]
        }
        # Reset file pointer to beginning
        file_obj.seek(0)
        media = MediaIoBaseUpload(io.BytesIO(file_obj.read()), mimetype=mimetype, resumable=True)
        file = service.files().create(body=file_metadata, media_body=media, fields='id, webViewLink').execute()
        link = file.get('webViewLink')

    # Log file in the "Files" sheet
    insert_row('Files', {
        'FileID': generate_id('Files', 'FileID'),
        'UserID': user_id,
        'TaskID': task_id,
        'FileName': filename,
        'DriveLink': link,
        'Status': 'Active',
        'Comments': f"Uploaded on {datetime.now().strftime('%Y-%m-%d')}"
    })
    return link



def get_all_subordinates_recursive(user_id):
    """Recursively fetches all UserIDs under a specific user in the hierarchy."""
    all_users = fetch_all('Users')
    subordinates = []
    
    def find_subs(uid):
        direct = [str(u['UserID']) for u in all_users if str(u.get('SupervisorID', '')) == str(uid)]
        for d_id in direct:
            if d_id not in subordinates:
                subordinates.append(d_id)
                find_subs(d_id)
    
    find_subs(user_id)
    return subordinates

def get_detailed_presence(viewer_id=None):
    """Calculates granular status for subordinates of the viewer (or all if CEO)."""
    all_users = fetch_all('Users')
    
    # Hierarchy Filter
    if viewer_id:
        viewer = next((u for u in all_users if str(u['UserID']) == str(viewer_id)), None)
        if viewer and viewer['Role'] != 'CEO' and viewer['Role'] != 'Admin':
            subs = get_all_subordinates_recursive(viewer_id)
            target_users = [u for u in all_users if str(u['UserID']) in subs and u['Role'] == 'Intern']
        else:
            target_users = [u for u in all_users if u['Role'] == 'Intern']
    else:
        target_users = [u for u in all_users if u['Role'] == 'Intern']

    all_attendance = fetch_all('AttendanceLogs')
    all_task_logs = fetch_all('TaskLogs')
    all_tasks = fetch_all('TaskMaster')
    
    today = datetime.now().strftime('%Y-%m-%d')
    details = []
    
    for user in target_users:
        u_logs = [l for l in all_attendance if str(l['UserID']) == str(user['UserID']) and l['Timestamp'].startswith(today)]
        u_logs.sort(key=lambda x: x['Timestamp'])
        
        status = 'Not Logged In'
        if u_logs:
            last_a = u_logs[-1]['Action']
            status = 'Clocked In' if last_a in ['clock_in', 'break_end'] else 'On Break' if last_a == 'break_start' else 'Clocked Out'
        
        current_task_name = 'None'
        current_duration = '0s'
        total_task_duration = 0
        
        active_log = next((l for l in all_task_logs if str(l['UserID']) == str(user['UserID']) and l['Status'] == 'Running'), None)
        if active_log:
            tm = next((t for t in all_tasks if str(t['TaskID']) == str(active_log['TaskID'])), None)
            current_task_name = tm['TaskName'] if tm else 'Unknown'
            start = datetime.strptime(active_log['StartTime'], "%Y-%m-%d %H:%M:%S")
            diff = datetime.now() - start
            current_duration = str(diff).split('.')[0]
            task_logs = [l for l in all_task_logs if str(l['UserID']) == str(user['UserID']) and str(l['TaskID']) == str(active_log['TaskID'])]
            total_task_duration = sum(int(l.get('Duration', 0)) for l in task_logs) + diff.total_seconds()

        details.append({
            'id': user['UserID'],
            'name': user['Name'],
            'status': status,
            'current_task': current_task_name,
            'current_duration': current_duration,
            'total_duration': f"{int(total_task_duration//3600)}h {int((total_task_duration%3600)//60)}m"
        })
    return details

def get_intern_presence(viewer_id=None, date_filter=None):
    """Calculates clocked in/out status for subordinates."""
    all_users = fetch_all('Users')
    
    if viewer_id:
        viewer = next((u for u in all_users if str(u['UserID']) == str(viewer_id)), None)
        if viewer and viewer['Role'] != 'CEO' and viewer['Role'] != 'Admin':
            subs = get_all_subordinates_recursive(viewer_id)
            target_users = [u for u in all_users if str(u['UserID']) in subs and u['Role'] == 'Intern']
        else:
            target_users = [u for u in all_users if u['Role'] == 'Intern']
    else:
        target_users = [u for u in all_users if u['Role'] == 'Intern']

    all_attendance = fetch_all('AttendanceLogs')
    today = date_filter or datetime.now().strftime('%Y-%m-%d')
    presence_list = []
    
    for user in target_users:
        user_logs = [l for l in all_attendance if str(l['UserID']) == str(user['UserID']) and l['Timestamp'].startswith(today)]
        user_logs.sort(key=lambda x: x['Timestamp'])
        
        status = 'Not Logged In'
        last_action = 'None'
        if user_logs:
            last_action = user_logs[-1]['Action']
            if last_action in ['clock_in', 'break_end']:
                status = 'Clocked In'
            elif last_action == 'break_start':
                status = 'On Break'
            elif last_action == 'clock_out':
                status = 'Clocked Out'
        
        presence_list.append({
            'id': user['UserID'],
            'name': user['Name'],
            'status': status,
            'last_action': last_action
        })
    return presence_list

