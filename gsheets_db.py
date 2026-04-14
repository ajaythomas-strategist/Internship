import os
import gspread
from oauth2client.service_account import ServiceAccountCredentials
from googleapiclient.discovery import build
from google.oauth2 import service_account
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
    'Users': ['UserID', 'Name', 'Identifier', 'Password', 'Role', 'Status', 'SupervisorID', 'ProfilePhoto'],
    'Groups': ['GroupID', 'Name', 'SupervisorID'],
    'GroupMembers': ['GroupID', 'InternID'],
    'AttendanceLogs': ['LogID', 'UserID', 'Action', 'Timestamp', 'Latitude', 'Longitude'],
    'TaskMaster': ['TaskID', 'TaskName', 'Description', 'ExpectedTime'],
    'TaskAssignment': ['AssignmentID', 'TaskID', 'AssignedTo', 'AssignedBy', 'Deadline', 'Status'],
    'TaskLogs': ['LogID', 'TaskID', 'UserID', 'StartTime', 'EndTime', 'Duration', 'Status', 'AttemptNo'],
    'Calendar': ['CalendarID', 'TaskID', 'UserID', 'Date', 'StartTime', 'EndTime', 'RecurringType', 'EndDate'],
    'Files': ['FileID', 'UserID', 'TaskID', 'FileName', 'DriveLink', 'Status', 'Comments'],
    'Leaves': ['LeaveID', 'UserID', 'Date', 'Reason', 'Status'],
    'Messages': ['MessageID', 'SenderID', 'ReceiverID', 'GroupID', 'Message', 'Timestamp', 'FileLink'],
    'Notifications': ['NotificationID', 'Title', 'Message', 'Type', 'TargetRole', 'TargetGroup', 'CreatedBy', 'Timestamp']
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
    client = get_gspread_client()
    if not client or not SHEET_ID:
        print("Sheets API Client or SHEET_ID not configured.")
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
                
    # Create Default Admin User
    admin_identifier = 'ajay.thestrategist@gmail.com'
    admin_user = fetch_one('Users', 'Identifier', admin_identifier)
    if not admin_user:
        insert_row('Users', {
            'UserID': generate_id('Users', 'UserID'),
            'Name': 'Ajay Thomas',
            'Identifier': admin_identifier,
            'Password': 'AjayThomas@1',
            'Role': 'Admin',
            'Status': 'Approved',
            'SupervisorID': ''
        })

# CRITICAL CRUD WRAPPERS

MOCK_DB = {ws: [] for ws in WORKSHEETS.keys()}
# Inject the requested admin user for immediate local testing
MOCK_DB['Users'] = [{
    'UserID': 1, 
    'Name': 'Ajay Thomas', 
    'Identifier': 'ajay.thestrategist@gmail.com', 
    'Password': 'AjayThomas@1', 
    'Role': 'Admin', 
    'Status': 'Approved', 
    'SupervisorID': '', 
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
        # Mock behavior for local testing if IDs missing
        print("Drive client or Folder ID missing. Simulated upload.")
        link = "https://drive.google.com/mock-link"
    else:
        from googleapiclient.http import MediaIoBaseUpload
        import io
        
        file_metadata = {
            'name': filename,
            'parents': [DRIVE_FOLDER_ID]
        }
        media = MediaIoBaseUpload(io.BytesIO(file_obj.read()), mimetype='application/octet-stream', resumable=True)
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

