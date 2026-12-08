# Wireframes (text)

Common layout: dark left sidebar (role-specific menu, user, change password, log out) + main content area.

## Login
```
+----------------------------+
|        College ERP         |
|  Username [______________] |
|  Password [______________] |
|  [        Sign in       ]  |
+----------------------------+
```

## Admin dashboard (+ administrative panel pages)
```
| Sidebar | Total students | Active | Fees collected | Outstanding | Overdue |
| Dashboard| [Manage students][Fee configuration][User management][Reports][Audit logs]
| Students | Panel pages: Students (CRUD/deactivate), Courses & Fees, Payments,
| Courses  |              User Management, Reports, Audit Logs
```

## Accountant dashboard
```
| Today's collection | Pending dues | Overdue installments | Payments today |
| [Collect payment] [Student fee details] [Payment history]
Collect Payment: search student -> payable now -> amount/method/reference/date
                 -> optional per-installment allocation table -> [Record payment] (receipt PDF downloads)
```

## Student dashboard
```
| Total assigned | Adjustments | Total paid | Outstanding |
| Notifications (overdue / due soon / payment received)    |
| Installments table [Invoice PDF]                         |
| Payment history with [Receipt PDF]                       |
```

## Reports
```
Report [v]  From [date] To [date] [Run]  [Excel] [PDF]
| result table |
```
